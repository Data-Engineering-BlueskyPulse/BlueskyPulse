/**
 * Export the report's four standalone HTML/SVG diagrams with local Chrome.
 * Usage: node latex/figures/render-report-diagrams.mjs [chrome-executable]
 * Requires Node.js 22+ and Chrome. No package install, web server or app access.
 * PDFs go beside their HTML sources; PNG previews go to the system temp folder.
 */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const chrome = process.argv[2] ?? (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : 'google-chrome');
const preview = process.env.REPORT_FIGURE_PREVIEW_DIR
  ?? await mkdtemp(path.join(tmpdir(), 'blueskypulse-report-figures-'));
await mkdir(preview, { recursive: true });
const profile = await mkdtemp(path.join(tmpdir(), 'blueskypulse-report-chrome-'));
const browser = spawn(chrome, [
  '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-pipe', `--user-data-dir=${profile}`,
  ...(process.platform === 'linux' && process.getuid() === 0 ? ['--no-sandbox'] : []),
], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });

let nextId = 0;
let pending = '';
let browserLog = '';
let exitReason;
const replies = new Map();
const events = new Map();
browser.stderr.on('data', chunk => { browserLog = (browserLog + chunk).slice(-4000); });
browser.on('error', error => {
  for (const { reject } of replies.values()) reject(error);
});
browser.on('exit', (code, signal) => {
  exitReason = new Error(`Chrome exited ${code ?? signal}: ${browserLog}`);
  for (const { reject } of replies.values()) reject(exitReason);
  replies.clear();
});
browser.stdio[4].on('data', chunk => {
  pending += chunk.toString();
  for (let end; (end = pending.indexOf('\0')) !== -1;) {
    const raw = pending.slice(0, end);
    pending = pending.slice(end + 1);
    if (!raw) continue;
    const message = JSON.parse(raw);
    if (message.id) {
      const reply = replies.get(message.id);
      if (!reply) continue;
      replies.delete(message.id);
      if (message.error) reply.reject(new Error(JSON.stringify(message.error)));
      else reply.resolve(message.result);
    } else {
      const key = `${message.sessionId}:${message.method}`;
      events.get(key)?.(message.params);
      events.delete(key);
    }
  }
});
function call(method, params = {}, sessionId) {
  if (exitReason) return Promise.reject(exitReason);
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => {
      replies.delete(id);
      reject(new Error(`Timed out: ${method}`));
    }, 20000);
    replies.set(id, {
      resolve: result => { clearTimeout(timeout); resolve(result); },
      reject: error => { clearTimeout(timeout); reject(error); },
    });
    browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
}
function loadEvent(sessionId) {
  return new Promise((resolve, reject) => {
    const key = `${sessionId}:Page.loadEventFired`;
    const timeout = setTimeout(() => { events.delete(key); reject(new Error('Page load timed out')); }, 20000);
    events.set(key, value => { clearTimeout(timeout); resolve(value); });
  });
}

try {
  for (const relative of [
    'serving/01_storage_layers.html',
    'serving/02_evidence_queries.html',
    'application/01_deployment_recovery.html',
    'application/02_exploration_permissions.html',
  ]) {
    const html = path.join(root, relative);
    await readFile(html); // Fail before creating a target if an input is missing.
    const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
    await call('Page.enable', {}, sessionId);
    await call('Emulation.setDeviceMetricsOverride', {
      width: 1120, height: 760, deviceScaleFactor: 1, mobile: false,
    }, sessionId);
    const loaded = loadEvent(sessionId);
    await call('Page.navigate', { url: pathToFileURL(html).href }, sessionId);
    await loaded;
    const inspection = await call('Runtime.evaluate', {
      expression: `document.fonts.ready.then(() => ({
        title: document.title,
        overflow: [...document.querySelectorAll('svg text')].flatMap(node => {
          const b = node.getBBox();
          if (b.x < 0 || b.y < 0 || b.x + b.width > 1120 || b.y + b.height > 760)
            return [node.textContent + ': outside canvas'];
          const anchor = { x: node.x.baseVal[0].value, y: node.y.baseVal[0].value };
          const box = [...document.querySelectorAll('svg rect')].map(rect => rect.getBBox())
            .find(rect => anchor.x >= rect.x && anchor.x < rect.x + rect.width
              && anchor.y >= rect.y && anchor.y <= rect.y + rect.height);
          return box && b.x + b.width > box.x + box.width - 8
            ? [node.textContent + ': outside node'] : [];
        }),
        stylesheet: document.styleSheets.length > 0 && getComputedStyle(document.querySelector('svg')).width === '1120px'
      }))`,
      awaitPromise: true, returnByValue: true,
    }, sessionId);
    if (inspection.exceptionDetails) throw new Error(JSON.stringify(inspection.exceptionDetails));
    const result = inspection.result.value;
    if (!result.stylesheet || result.overflow.length) throw new Error(JSON.stringify(result));
    const pdf = await call('Page.printToPDF', {
      printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false,
      marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0,
      paperWidth: 1120 / 96, paperHeight: 760 / 96,
    }, sessionId);
    await writeFile(html.replace(/\.html$/, '.pdf'), Buffer.from(pdf.data, 'base64'));
    const screenshot = await call('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: 1120, height: 760, scale: 1 },
    }, sessionId);
    const png = path.join(preview, path.basename(relative, '.html') + '.png');
    await writeFile(png, Buffer.from(screenshot.data, 'base64'));
    console.log(`${relative}: PDF exported; text inside canvas; preview ${png}`);
    await call('Target.closeTarget', { targetId });
  }
} finally {
  if (!exitReason) await call('Browser.close').catch(() => browser.kill());
}
