"""Coordinate real Chromium/session/DB acceptance against the fixed disposable project.

Requires Docker, Python stdlib and Playwright 1.56.1 installed in --browser-tools.
The browser image contains Chromium; it does not mount the Docker socket.
"""
import argparse
import json
import pathlib
import subprocess
import time
import urllib.error
import urllib.request
import uuid

PROJECT = 'blueskypulse-app-test'
ROOT = pathlib.Path(__file__).resolve().parents[2]
BROWSER_IMAGE = 'mcr.microsoft.com/playwright:v1.56.1-noble@sha256:f1e7e01021efd65dd1a2c56064be399f3e4de00fd021ac561325f2bfbb2b837a'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docker-config')
    parser.add_argument('--docker-host')
    parser.add_argument('--browser-tools', type=pathlib.Path, required=True)
    args = parser.parse_args()
    docker = ['docker']
    if args.docker_config:
        docker += ['--config', args.docker_config]
    if args.docker_host:
        docker += ['--host', args.docker_host]

    def run(*command):
        return subprocess.check_output([*docker, *command], text=True).strip()

    def sql(statement):
        return run('exec', PROJECT + '-postgres-1', 'psql', '-X', '-v', 'ON_ERROR_STOP=1',
                   '-U', 'app_test', '-d', 'postgres', '-At', '-c', statement)

    def app_sql(statement):
        return run('exec', PROJECT + '-postgres-1', 'psql', '-X', '-v', 'ON_ERROR_STOP=1',
                   '-U', 'app_test', '-d', 'blueskypulse_app_test', '-At', '-c', statement)

    def http(path):
        if path.startswith('/actuator/'):
            result = run('exec', PROJECT + '-backend-1', 'curl', '--silent', '--max-time', '12',
                         '--write-out', '\n%{http_code}', 'http://localhost:8080' + path)
            body, status = result.rsplit('\n', 1)
            return int(status), body
        try:
            response = urllib.request.urlopen('http://127.0.0.1:13000' + path, timeout=12)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            return response.status, response.read().decode()

    for service in ('backend', 'dashboard', 'postgres'):
        data = json.loads(run('inspect', f'{PROJECT}-{service}-1'))[0]
        assert data['Config']['Labels']['com.docker.compose.project'] == PROJECT
    evidence = ROOT / 'docs/features/02-account-workspace/evidence'
    evidence.mkdir(parents=True, exist_ok=True)
    for path in [evidence / 'phase.json', *evidence.glob('*.done')]:
        path.unlink(missing_ok=True)
    name = PROJECT + '-browser-acceptance'
    commands = [*docker, 'run', '--rm', '--name', name, '--network', PROJECT + '_default',
                '-v', f'{args.browser_tools.resolve()}:/tools:ro',
                '-v', f'{ROOT / "dashboard/e2e"}:/tests:ro', '-v', f'{evidence}:/evidence',
                '-e', 'NODE_PATH=/tools/node_modules', BROWSER_IMAGE,
                'node', '/tests/account-workspace.mjs']
    process = subprocess.Popen(commands)
    completed = set()
    checks = []
    deadline = time.monotonic() + 240
    try:
        while process.poll() is None:
            if time.monotonic() > deadline:
                raise TimeoutError('Browser acceptance exceeded 240 seconds')
            phase = evidence / 'phase.json'
            if phase.exists():
                try:
                    request = json.loads(phase.read_text())
                except json.JSONDecodeError:
                    continue
                action = request['action']
                user = str(uuid.UUID(request['user']))
                if action not in completed:
                    if action == 'csrf-reset':
                        count = app_sql(f"DELETE FROM app.spring_session_attributes WHERE session_primary_id IN (SELECT primary_id FROM app.spring_session WHERE principal_name='{user}') AND attribute_name ILIKE '%csrf%'")
                        assert count != 'DELETE 0', 'No CSRF token deleted'
                    elif action == 'restart':
                        run('restart', PROJECT + '-backend-1')
                        for _ in range(60):
                            data = json.loads(run('inspect', PROJECT + '-backend-1'))[0]
                            if data['State']['Health']['Status'] == 'healthy':
                                break
                            time.sleep(0.5)
                        else:
                            raise AssertionError('Backend did not recover')
                    elif action == 'db-offline':
                        sql('ALTER DATABASE blueskypulse_app_test ALLOW_CONNECTIONS false')
                        sql("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='blueskypulse_app_test'")
                        assert http('/actuator/health/liveness')[0] == 200
                        assert http('/api/v1/health')[0] == 200
                        assert http('/actuator/health/readiness')[0] == 503
                        checks.append('AC14: DB outage readiness=503, liveness/public process health=200')
                    elif action == 'db-online':
                        sql('ALTER DATABASE blueskypulse_app_test ALLOW_CONNECTIONS true')
                    elif action == 'user-role':
                        app_sql(f"UPDATE app.workspace_membership SET role='USER' WHERE user_id='{user}'")
                    elif action == 'grant-update':
                        app_sql(f"INSERT INTO app.permission_override(membership_id,permission_code,effect) SELECT id,'workspace.update','ALLOW' FROM app.workspace_membership WHERE user_id='{user}'")
                    elif action == 'expire':
                        app_sql(f"UPDATE app.spring_session SET expiry_time=0,last_access_time=0 WHERE principal_name='{user}'")
                    else:
                        raise AssertionError('Unknown phase: ' + action)
                    completed.add(action)
                    (evidence / (action + '.done')).write_text('ok')
            time.sleep(0.1)
        assert process.returncode == 0, f'Browser exit={process.returncode}'
        assert completed == {'csrf-reset', 'restart', 'db-offline', 'db-online', 'user-role', 'grant-update', 'expire'}
        (evidence / 'runtime-results.json').write_text(json.dumps({'phases': sorted(completed), 'checks': checks}, indent=2))
    finally:
        # Always restore test DB access, including browser assertion failure.
        sql('ALTER DATABASE blueskypulse_app_test ALLOW_CONNECTIONS true')
        if process.poll() is None:
            run('rm', '-f', name)
            process.wait(timeout=15)
        for path in [evidence / 'phase.json', *evidence.glob('*.done')]:
            path.unlink(missing_ok=True)


if __name__ == '__main__':
    main()
