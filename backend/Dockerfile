FROM maven:3.9.9-eclipse-temurin-21@sha256:3a4ab3276a087bf276f79cae96b1af04f53731bec53fb2e651aca79e4b10211e AS dependencies
WORKDIR /build
COPY pom.xml ./
RUN --mount=type=cache,target=/root/.m2 mvn -B -ntp -Daether.connector.connectTimeout=30000 -Daether.connector.requestTimeout=60000 dependency:resolve

FROM dependencies AS source
COPY src ./src
# Tests create the pipeline's tables from these scripts.
COPY db ./db

FROM source AS test
RUN --mount=type=cache,target=/root/.m2 mvn -B -ntp -Daether.connector.connectTimeout=30000 -Daether.connector.requestTimeout=60000 test-compile dependency:go-offline && cp -a /root/.m2 /opt/maven-cache
ENV MAVEN_OPTS="-Dmaven.repo.local=/opt/maven-cache/repository"
CMD ["mvn", "-B", "-ntp", "verify"]

FROM source AS build
RUN --mount=type=cache,target=/root/.m2 mvn -B -ntp -Daether.connector.connectTimeout=30000 -Daether.connector.requestTimeout=60000 -DskipTests package

FROM eclipse-temurin:21-jre@sha256:0b99b3376fbb50dbf9c0af8535fdd5b8eb0d3fdfc8b1e4967f383b6919f6901a AS runtime
ENV SERVER_PORT=8080
RUN groupadd --gid 10001 app && useradd --uid 10001 --gid app --no-create-home app
WORKDIR /app
COPY --from=build --chown=app:app /build/target/blueskypulse-backend.jar ./app.jar
USER app
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
