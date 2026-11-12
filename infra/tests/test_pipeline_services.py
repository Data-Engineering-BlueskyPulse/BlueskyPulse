"""The background pipeline services exist only under the `pipeline` profile and resume checkpoints."""
import unittest

from test_shared_app_topology import compose_config

PIPELINE = {'collector-worker', 'processing-stream', 'processing-sink'}


class PipelineServicesTest(unittest.TestCase):
    def test_pipeline_services_need_the_pipeline_profile(self):
        self.assertFalse(PIPELINE & set(compose_config('docker-compose.yml')['services']))
        self.assertFalse(PIPELINE & set(compose_config('docker-compose.yml', 'tools')['services']))
        self.assertTrue(PIPELINE <= set(compose_config('docker-compose.yml', 'pipeline')['services']))

    def test_commands_and_restart_policies(self):
        services = compose_config('docker-compose.yml', 'pipeline')['services']
        self.assertEqual(services['collector-worker']['command'][:3], ['bluesky-collector', 'worker', 'run'])
        self.assertIn('realtime', services['collector-worker']['command'])
        self.assertEqual(services['collector-worker']['restart'], 'unless-stopped')
        for name, command in (('processing-stream', 'stream'), ('processing-sink', 'stream-interactions')):
            service = services[name]
            self.assertEqual(service['command'][-2:], [command, '--checkpoint'], name)
            self.assertEqual(service['restart'], 'on-failure:5', name)

    def test_streams_wait_for_dependencies_and_use_separate_roots(self):
        services = compose_config('docker-compose.yml', 'pipeline')['services']
        for name in ('processing-stream', 'processing-sink'):
            depends = services[name]['depends_on']
            for dependency in ('postgres', 'kafka', 'clickhouse', 'hazelcast'):
                self.assertEqual(depends[dependency]['condition'], 'service_healthy', name)
        # Both streams share one root variable; the app derives different sub-roots per command.
        self.assertEqual(services['processing-stream']['environment']['PROCESSING_CHECKPOINT_DIR'],
                         services['processing-sink']['environment']['PROCESSING_CHECKPOINT_DIR'])
        self.assertNotIn('PROCESSING_INTERACTION_CHECKPOINT_DIR', services['processing-sink']['environment'])


if __name__ == '__main__':
    unittest.main()
