"""Regression checks against the disposable blueskypulse-app-test Compose project."""
import argparse
import json
import subprocess
import sys
import time
import unittest
import urllib.error
import urllib.request

DOCKER = ["docker"]
PROJECT = "blueskypulse-app-test"
BASE_URL = "http://127.0.0.1:13000"


def docker(*args):
    return subprocess.check_output([*DOCKER, *args], text=True).strip()


def inspect(name):
    return json.loads(docker("inspect", name))[0]


def get(path):
    try:
        response = urllib.request.urlopen(BASE_URL + path, timeout=8)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        return response.status, response.read().decode()


def wait_until(check, timeout=30):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if check():
            return True
        time.sleep(0.5)
    return False


class AppRuntimeTest(unittest.TestCase):
    def test_ac05_proxy_recovers_when_backend_changes_ip(self):
        backend = PROJECT + "-backend-1"
        dashboard = PROJECT + "-dashboard-1"
        network = PROJECT + "_default"
        # Refuse to mutate anything outside the explicitly disposable project.
        for name in (backend, dashboard):
            self.assertEqual(
                inspect(name)["Config"]["Labels"]["com.docker.compose.project"],
                PROJECT,
            )
        self.assertEqual(get("/api/v1/health")[0], 200)
        old_ip = inspect(backend)["NetworkSettings"]["Networks"][network]["IPAddress"]
        image = inspect(dashboard)["Image"]
        reservation = None
        try:
            docker("stop", "-t", "30", backend)
            self.assertEqual(get("/")[0], 200)
            status, body = get("/api/v1/health")
            self.assertIn(status, (502, 504))
            self.assertNotIn('<div id="root">', body)
            # Occupy the released address so restart must use a different one.
            reservation = docker(
                "run", "-d", "--network", network, "--ip", old_ip,
                "--entrypoint", "/bin/sleep", image, "120",
            )
            docker("start", backend)
            self.assertTrue(wait_until(
                lambda: inspect(backend)["State"]["Health"]["Status"] == "healthy"
            ), "Backend did not recover")
            new_ip = inspect(backend)["NetworkSettings"]["Networks"][network]["IPAddress"]
            self.assertNotEqual(old_ip, new_ip)
            self.assertTrue(wait_until(
                lambda: get("/api/v1/health")[0] == 200, timeout=15
            ), "Proxy kept the old backend IP after restart")
            self.assertEqual(json.loads(get("/api/v1/health")[1]), {
                "status": "UP", "service": "blueskypulse-backend",
            })
        finally:
            try:
                if reservation:
                    docker("rm", "-f", reservation)
            finally:
                if not inspect(backend)["State"]["Running"]:
                    docker("start", backend)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--docker-config")
    parser.add_argument("--docker-host")
    options, remaining = parser.parse_known_args()
    if options.docker_config:
        DOCKER += ["--config", options.docker_config]
    if options.docker_host:
        DOCKER += ["--host", options.docker_host]
    unittest.main(argv=[sys.argv[0], *remaining])
