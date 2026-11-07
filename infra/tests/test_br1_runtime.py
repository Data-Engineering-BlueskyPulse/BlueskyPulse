"""BR1 browser runner for the fixed disposable app test project only."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import time
import uuid
import urllib.request
import urllib.error

ROOT = Path(__file__).resolve().parents[2]
PROJECT = 'blueskypulse-app-test'
IMAGE = 'mcr.microsoft.com/playwright:v1.56.1-noble@sha256:f1e7e01021efd65dd1a2c56064be399f3e4de00fd021ac561325f2bfbb2b837a'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--docker-config')
    parser.add_argument('--docker-host')
    parser.add_argument('--browser-tools', type=Path, required=True)
    args = parser.parse_args()
    docker = ['docker']
    if args.docker_config:
        docker += ['--config', args.docker_config]
    if args.docker_host:
        docker += ['--host', args.docker_host]
    for service in ['backend', 'dashboard', 'postgres']:
        info = json.loads(subprocess.check_output(docker + ['inspect', PROJECT + '-' + service + '-1']))[0]
        assert info['Config']['Labels']['com.docker.compose.project'] == PROJECT
    out = ROOT / 'docs/features/03-br1-analytics/preview'
    out.mkdir(parents=True, exist_ok=True)
    for p in [out / 'phase.json', *out.glob('*.done')]:
        p.unlink(missing_ok=True)
    compose = docker + ['compose', '--env-file', str(ROOT / '.env'), '-f', str(ROOT / 'infra/docker-compose.test.yml'), '-p', PROJECT]

    def mode(value):
        env = {**os.environ, 'APP_ANALYTICS_MODE': value}
        subprocess.run(compose + ['up', '-d', '--no-build', '--force-recreate', '--wait', 'backend'], env=env, check=True, stdout=subprocess.DEVNULL)
        for _ in range(30):
            try:
                with urllib.request.urlopen('http://127.0.0.1:13000/api/v1/health', timeout=3) as response:
                    if response.status == 200:
                        return
            except (urllib.error.URLError, TimeoutError):
                pass
            time.sleep(.5)
        raise AssertionError('Proxy did not recover after mode switch')

    container = PROJECT + '-br1-browser'
    cmd = docker + ['run', '--rm', '--name', container, '--network', PROJECT + '_default', '-v', f'{args.browser_tools.resolve()}:/tools:ro', '-v', f'{ROOT / "dashboard/e2e"}:/tests:ro', '-v', f'{out}:/evidence', IMAGE, 'node', '/tests/topic-activity.mjs']
    process = subprocess.Popen(cmd)
    completed = set()
    try:
        deadline = time.monotonic() + 180
        while process.poll() is None:
            if time.monotonic() > deadline:
                raise TimeoutError('BR1 preview timed out')
            phase = out / 'phase.json'
            if phase.exists():
                try:
                    data = json.loads(phase.read_text())
                except json.JSONDecodeError:
                    continue
                action = data['action']
                user = str(uuid.UUID(data['user']))
                if action not in completed:
                    if action in ['live', 'fixture']:
                        mode(action)
                    elif action == 'deny-evidence':
                        sql = f"UPDATE app.workspace_membership SET role='USER' WHERE user_id='{user}'; INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'evidence.read','DENY' FROM app.workspace_membership WHERE user_id='{user}'"
                        subprocess.run(docker + ['exec', PROJECT + '-postgres-1', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'app_test', '-d', 'blueskypulse_app_test', '-c', sql], check=True, stdout=subprocess.DEVNULL)
                    else:
                        raise AssertionError('Unknown phase')
                    completed.add(action)
                    (out / (action + '.done')).write_text('ok')
            time.sleep(.1)
        assert process.returncode == 0, 'BR1 browser failed'
    finally:
        if process.poll() is None:
            subprocess.run(docker + ['rm', '-f', container], check=True, stdout=subprocess.DEVNULL)
            process.wait(timeout=15)
        mode('fixture')
        for p in [out / 'phase.json', *out.glob('*.done')]:
            p.unlink(missing_ok=True)


if __name__ == '__main__':
    main()
