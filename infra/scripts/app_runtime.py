#!/usr/bin/env python3
"""Independent native and Docker app entry points; never sources the root .env."""
import argparse
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
# Older .env files point the native backend at the Docker host name.
LEGACY_DB_URL = "jdbc:postgresql://db:5432/bluesky?currentSchema=app"
LOCAL_DB_URL = "jdbc:postgresql://localhost:5432/bluesky?currentSchema=app"


class RuntimeErrorMessage(Exception):
    """An actionable error safe to display without configuration values."""


def load_environment(root, process_environment):
    """Read literal dotenv assignments without shell or variable expansion."""
    values = {}
    path = root / ".env"
    if path.exists():
        for number, line in enumerate(path.read_text().splitlines(), 1):
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            if line.startswith("export "):
                line = line[7:].lstrip()
            match = re.fullmatch(r"([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)", line)
            if not match:
                raise RuntimeErrorMessage(f"Invalid .env assignment at line {number}.")
            key, value = match.groups()
            if value.startswith(("'", '"')):
                quote = value[0]
                closing = value.rfind(quote)
                if closing == 0 or value[closing + 1:].strip().split("#", 1)[0]:
                    raise RuntimeErrorMessage(f"Invalid .env quoting at line {number}.")
                value = value[1:closing]
            else:
                value = re.split(r"\s+#", value, maxsplit=1)[0].rstrip()
            values[key] = value
    return {**values, **process_environment}


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("db-up", "fe-local", "be-docker", "docker-up", "fe-stop", "be-stop", "fe-logs", "be-logs"):
        commands.add_parser(name)
    commands.add_parser("be-local").add_argument("--debug", action="store_true")
    commands.add_parser("fe-docker").add_argument("--backend", choices=("local", "docker"), default="docker")
    return parser.parse_args(argv)


def local_backend_environment(source):
    env = dict(source)
    if env.get("APP_DB_URL", LEGACY_DB_URL) == LEGACY_DB_URL:
        env["APP_DB_URL"] = LOCAL_DB_URL
    env["SERVER_PORT"] = env.get("APP_BACKEND_PORT", "8081")
    env["SERVER_ADDRESS"] = env.get("APP_SERVER_ADDRESS", "127.0.0.1")
    return env


def backend_command(debug):
    command = ["mvn", "-B", "-ntp", "spring-boot:run"]
    if debug:
        command.append("-Dspring-boot.run.jvmArguments=-agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=127.0.0.1:5005")
    return command


def run(command, root, env):
    try:
        subprocess.run(command, cwd=root, env=env, check=True)
    except FileNotFoundError:
        raise RuntimeErrorMessage(f"Required command is unavailable: {command[0]}") from None
    except subprocess.CalledProcessError as error:
        raise RuntimeErrorMessage(f"{command[0]} exited with status {error.returncode}.") from None


def capture(command, env):
    try:
        result = subprocess.run(command, env=env, capture_output=True, text=True, check=True)
        return result.stdout + result.stderr
    except (OSError, subprocess.CalledProcessError):
        return ""


def require_command(name, env):
    if not shutil.which(name, path=env.get("PATH")):
        raise RuntimeErrorMessage(f"Install {name} before running this command; no system tools are installed automatically.")


def configured_port(env, key, default):
    try:
        port = int(env.get(key, default))
        if not 1 <= port <= 65535:
            raise ValueError
        return port
    except ValueError:
        raise RuntimeErrorMessage(f"{key} must be a port from 1 to 65535.") from None


def ensure_port_free(port, address="127.0.0.1"):
    try:
        with socket.socket() as probe:
            # Match the server's reuse behavior after a just-closed connection.
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            probe.bind((address, port))
    except OSError:
        raise RuntimeErrorMessage(f"Port {port} is already in use or unavailable. Stop its owner or choose another app port; no process was killed.") from None


def java_environment(source, root=ROOT):
    env = dict(source)
    if not env.get("JAVA_HOME"):
        prefix = capture(["brew", "--prefix", "openjdk@21"], env).strip()
        candidate = Path(prefix) / "libexec/openjdk.jdk/Contents/Home"
        if prefix and (candidate / "bin/java").is_file():
            env["JAVA_HOME"] = str(candidate)
        else:
            local_java_home = root / ".local-tools/jdk-21/Contents/Home"
            if (local_java_home / "bin/java").is_file():
                env["JAVA_HOME"] = str(local_java_home)
            else:
                java_home = capture(["/usr/libexec/java_home", "-v", "21"], env).strip()
                if java_home:
                    env["JAVA_HOME"] = java_home
    if env.get("JAVA_HOME"):
        env["PATH"] = str(Path(env["JAVA_HOME"]) / "bin") + os.pathsep + env.get("PATH", "")
    java = str(Path(env["JAVA_HOME"]) / "bin/java") if env.get("JAVA_HOME") else "java"
    if not re.search(r'version "21(?:\.|\")', capture([java, "-version"], env)):
        raise RuntimeErrorMessage("JDK 21 is required. Set JAVA_HOME to JDK 21, or install Homebrew openjdk@21.")
    javac = str(Path(env["JAVA_HOME"]) / "bin/javac") if env.get("JAVA_HOME") else "javac"
    if not re.search(r"javac 21(?:\.|\s|$)", capture([javac, "-version"], env)):
        raise RuntimeErrorMessage("A full JDK 21 including javac is required.")
    if not shutil.which("mvn", path=env.get("PATH")):
        local_maven_bin = root / ".local-tools/apache-maven-3.9.9/bin"
        if (local_maven_bin / "mvn").is_file():
            env["PATH"] = env.get("PATH", "") + os.pathsep + str(local_maven_bin)
    require_command("mvn", env)
    return env


def compose_command(root, app=False):
    filename = "docker-compose.app.yml" if app else "docker-compose.yml"
    return ["docker", "compose", "--env-file", str(root / ".env"), "-f", str(root / "infra" / filename)]


def start_database(root, env):
    run(compose_command(root) + ["up", "-d", "--wait", "postgres"], root, env)


def run_docker(options, root, env):
    env = dict(env)
    command = options.command
    if command == "db-up":
        start_database(root, env)
        return
    if command == "docker-up":
        start_database(root, env)
        env["API_UPSTREAM"] = "backend:8080"
        run(compose_command(root, app=True) + ["up", "-d", "--build", "--wait"], root, env)
        return
    if command == "be-docker":
        start_database(root, env)
        run(compose_command(root, app=True) + ["up", "-d", "--no-deps", "--build", "--wait", "backend"], root, env)
    if command == "fe-docker":
        port = configured_port(env, "APP_BACKEND_PORT", "8081")
        local = options.backend == "local"
        env["API_UPSTREAM"] = f"host.docker.internal:{port}" if local else "backend:8080"
        if local:
            print("Docker frontend will reach the native backend through host.docker.internal; start be-local first.", flush=True)
        run(compose_command(root, app=True) + ["up", "-d", "--no-deps", "--build", "--wait", "frontend"], root, env)
    if command.endswith(("-stop", "-logs")):
        service = "frontend" if command.startswith("fe-") else "backend"
        print("This command manages the Docker service. Native runs use Ctrl-C and log to their terminal.", flush=True)
        action = ["stop", service] if command.endswith("-stop") else ["logs", "--follow", "--tail", "100", service]
        run(compose_command(root, app=True) + action, root, env)


def run_backend(options, root, env):
    env = java_environment(local_backend_environment(env))
    ensure_port_free(configured_port(env, "APP_BACKEND_PORT", "8081"), env["SERVER_ADDRESS"])
    if options.debug:
        ensure_port_free(5005)
    require_command("docker", env)
    start_database(root, env)
    print("Starting native backend in foreground; Ctrl-C stops it.", flush=True)
    command = backend_command(options.debug)
    repository = root / ".local-tools/m2/repository"
    if repository.is_dir() and not env.get("MAVEN_OPTS"):
        command.append(f"-Dmaven.repo.local={repository}")
    run(command, root / "backend", env)


def run_frontend(root, env):
    require_command("node", env)
    require_command("npm", env)
    match = re.fullmatch(r"v(\d+)\.(\d+)\.(\d+)\s*", capture(["node", "--version"], env))
    if not match or tuple(map(int, match.groups())) < (22, 12, 0):
        raise RuntimeErrorMessage("Node.js >=22.12.0 is required; use your Node version manager.")
    port = configured_port(env, "APP_FRONTEND_PORT", "5173")
    ensure_port_free(port)
    env = dict(env)
    backend_port = configured_port(env, "APP_BACKEND_PORT", "8081")
    env.setdefault("APP_API_PROXY_TARGET", f"http://127.0.0.1:{backend_port}")
    if not (root / "dashboard/node_modules").is_dir():
        run(["npm", "ci"], root / "dashboard", env)
    print("Starting native frontend in foreground; Ctrl-C stops it.", flush=True)
    run(["npm", "run", "dev", "--", "--host", "127.0.0.1", "--port", str(port), "--strictPort"], root / "dashboard", env)


def main(argv=None):
    options = parse_args(argv)
    try:
        env = load_environment(ROOT, os.environ)
        if options.command == "be-local":
            run_backend(options, ROOT, env)
        elif options.command == "fe-local":
            run_frontend(ROOT, env)
        else:
            require_command("docker", env)
            run_docker(options, ROOT, env)
        return 0
    except RuntimeErrorMessage as error:
        print(f"app: {error}", file=sys.stderr)
        return 1
    except OSError:
        print("app: Could not read local configuration or launch the requested command.", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())
