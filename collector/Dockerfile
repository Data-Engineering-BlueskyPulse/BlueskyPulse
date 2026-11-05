FROM python:3.11-slim

WORKDIR /app

# System deps
RUN apt-get update && apt-get install -y --no-install-recommends \
        libpq5 \
    && rm -rf /var/lib/apt/lists/*

# Install Python package
COPY pyproject.toml ./
COPY src ./src
COPY migrations ./migrations
RUN pip install --no-cache-dir -e "."

# Staging volume for .part downloads
RUN mkdir -p /app/data/staging

ENTRYPOINT ["bluesky-collector"]
CMD ["worker", "run"]
