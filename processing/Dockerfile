FROM python:3.15.0-slim-trixie@sha256:f5b92f2a669a4c347044f29367f31983280b648250ca94dea66f98c53bc87e58 AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends openjdk-21-jre-headless \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 processing \
    && useradd --uid 10001 --gid processing --create-home processing

WORKDIR /app/processing
ENV PATH="/app/processing/.venv/bin:${PATH}" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

COPY requirements-build.lock requirements-dev.lock ./
RUN python -m venv .venv \
    && .venv/bin/python -m pip install --require-hashes --index-url https://pypi.org/simple -r requirements-build.lock \
    && .venv/bin/python -m pip install --require-hashes --no-build-isolation --index-url https://pypi.org/simple -r requirements-dev.lock \
    && .venv/bin/python -m pip check \
    && rm -rf /root/.cache/pip

COPY pyproject.toml README.md kafka-jars.lock ./
COPY src ./src
COPY tests ./tests
RUN .venv/bin/python -m pip install --no-index --no-deps --no-build-isolation -e . \
    && mkdir -p data .cache \
    && chown processing:processing . data .cache

USER processing
ENTRYPOINT ["python", "-m", "bluesky_processing"]
CMD ["stream-bronze"]

FROM runtime AS development
USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/* \
    && chown -R processing:processing /app/processing/.venv
USER processing
RUN git config --global --add safe.directory /workspaces/BlueskyPulse
