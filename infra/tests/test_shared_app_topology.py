"""Resolve actual Compose merges: shared dev DB must never leak into test runtime."""
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


def compose_config(filename, *profiles):
    with tempfile.NamedTemporaryFile() as env_file:
        command = ['docker', 'compose', '--env-file', env_file.name, '-f',
                   str(ROOT / 'infra' / filename)]
        for profile in profiles:
            command.extend(['--profile', profile])
        return json.loads(subprocess.check_output(command + ['config', '--format', 'json'], cwd=ROOT))


class SharedAppTopologyTest(unittest.TestCase):
    def test_production_has_no_second_database_and_uses_infra_network(self):
        config = compose_config('docker-compose.app.yml')
        self.assertEqual(set(config['services']), {'frontend', 'backend'})
        backend = config['services']['backend']
        self.assertEqual(set(backend['networks']), {'default', 'infra'})
        self.assertTrue(config['networks']['infra']['external'])
        self.assertIn('postgres:5432', backend['environment']['APP_DB_URL'])
        self.assertTrue(all(port['host_ip'] == '127.0.0.1' for port in backend['ports']))

    def test_disposable_runtime_has_no_shared_network_or_host_ports(self):
        config = compose_config('docker-compose.test.yml', 'runtime', 'test')
        self.assertEqual(set(config['services']), {'frontend', 'backend', 'backend-tests', 'db'})
        self.assertEqual(set(config.get('networks', {})), {'default'})
        for name in ('frontend', 'backend', 'backend-tests'):
            service = config['services'][name]
            self.assertFalse(service.get('ports'), name)
            self.assertFalse(set(service.get('networks', {})) - {'default'}, name)
        self.assertIn('/var/lib/postgresql/data', config['services']['db']['tmpfs'])
        self.assertIn('db:5432/bluesky_test', config['services']['backend']['environment']['APP_DB_URL'])
        self.assertEqual(config['services']['frontend']['environment']['API_UPSTREAM'], 'backend:8080')
        self.assertEqual(config['services']['backend']['environment']['APP_CLICKHOUSE_URL'], '')

    def test_analytics_store_defaults_to_infra_clickhouse_without_password(self):
        backend = compose_config('docker-compose.app.yml')['services']['backend']
        self.assertEqual(backend['environment']['APP_CLICKHOUSE_URL'], 'http://clickhouse:8123')
        self.assertEqual(backend['environment']['APP_CLICKHOUSE_USER'], 'bluesky_app')
        self.assertEqual(backend['environment']['APP_CLICKHOUSE_PASSWORD'], '')

    def test_frontend_can_start_independently_of_docker_backend(self):
        config = compose_config('docker-compose.app.yml')
        self.assertFalse(config['services']['frontend'].get('depends_on'))
        self.assertIn('API_UPSTREAM', config['services']['frontend']['environment'])


if __name__ == '__main__':
    unittest.main()
