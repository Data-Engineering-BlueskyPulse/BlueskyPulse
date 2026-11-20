FROM python:3.12-slim-trixie@sha256:aa943ce411423c7582288f18707ff66eddcbaeb510502d747a72aeb34f30d159 AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_DISABLE_PIP_VERSION_CHECK=1

FROM base AS build
RUN apt-get update \
    && apt-get install -y --no-install-recommends openjdk-21-jdk-headless libpq5 \
    && rm -rf /var/lib/apt/lists/*
COPY processing_alt/requirements.lock /tmp/requirements.lock
RUN python -m pip install --no-cache-dir -r /tmp/requirements.lock && python -m pip check
RUN mkdir -p /opt/flink-connectors \
    && python -c "from urllib.request import urlretrieve; urlretrieve('https://repo.maven.apache.org/maven2/org/apache/flink/flink-sql-connector-kafka/5.0.0-2.2/flink-sql-connector-kafka-5.0.0-2.2.jar', '/opt/flink-connectors/kafka.jar')" \
    && echo '5605c691d11a501382c383fecba37a7a552467da5ab7ba904ef5d6f3d62c5616  /opt/flink-connectors/kafka.jar' | sha256sum --check
COPY processing_alt/java/KafkaEnvelope.java /tmp/KafkaEnvelope.java
RUN flink_lib="$(python -c 'from pathlib import Path; import pyflink; print(Path(pyflink.__file__).parent / "lib")')" \
    && javac -proc:none -cp "$flink_lib/*:/opt/flink-connectors/kafka.jar" -d /tmp/classes /tmp/KafkaEnvelope.java \
    && jar --create --file /opt/flink-connectors/kafka-envelope.jar -C /tmp/classes .

FROM base AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends openjdk-21-jre-headless libpq5 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 processing \
    && useradd --uid 10001 --gid processing --create-home processing
COPY --from=build /usr/local /usr/local
COPY --from=build /opt/flink-connectors /opt/flink-connectors
COPY processing/src /app/processing/src
COPY processing_alt/src /app/processing_alt/src
COPY clickhouse/migrations /app/clickhouse/migrations
COPY backend/db /app/backend/db
ENV PYTHONPATH=/app/processing_alt/src:/app/processing/src FLINK_LOG_DIR=/tmp/flink-logs
WORKDIR /app/processing_alt
RUN mkdir data "$FLINK_LOG_DIR" && chown processing:processing data "$FLINK_LOG_DIR"
USER processing
ENTRYPOINT ["python", "-m", "bluesky_processing_alt"]
CMD ["stream"]
