FROM python:3.15.0-slim-trixie@sha256:f5b92f2a669a4c347044f29367f31983280b648250ca94dea66f98c53bc87e58

RUN apt-get update \
    && apt-get install -y --no-install-recommends openjdk-25-jre-headless git \
    && java -version \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 vscode \
    && useradd --uid 10001 --gid vscode --create-home vscode \
    && mkdir -p /app/processing/data /app/processing/.cache /workspaces/BlueskyPulse \
    && chown -R vscode:vscode /app /workspaces/BlueskyPulse

ENV PATH="/app/.venv/bin:${PATH}" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1

COPY processing/requirements-build.lock processing/requirements-dev.lock /tmp/python-locks/
USER vscode
RUN python -m venv /app/.venv \
    && python -m pip install --require-hashes --index-url https://pypi.org/simple -r /tmp/python-locks/requirements-build.lock \
    && python -m pip install --require-hashes --no-build-isolation --index-url https://pypi.org/simple -r /tmp/python-locks/requirements-dev.lock \
    && python -m pip check \
    && git config --global --add safe.directory /workspaces/BlueskyPulse

WORKDIR /workspaces/BlueskyPulse
CMD ["sleep", "infinity"]
