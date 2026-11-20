FROM python:3.12-slim-trixie@sha256:aa943ce411423c7582288f18707ff66eddcbaeb510502d747a72aeb34f30d159

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 MPLBACKEND=Agg
RUN python -m pip install --no-cache-dir kafka-python==3.0.13 matplotlib==3.10.8
COPY bench.py resources.py /app/
WORKDIR /data
ENTRYPOINT ["python", "/app/bench.py"]
