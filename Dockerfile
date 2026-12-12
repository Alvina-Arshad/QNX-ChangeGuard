# Hosted, read-only public demo of QNX ChangeGuard (see docs/PUBLIC_DEMO.md).
# The local tool does not need this: use scripts/setup.sh. No QNX SDP or target is involved here.

FROM node:22-slim AS ui
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    CHANGEGUARD_PUBLIC=1 CHANGEGUARD_DB=/tmp/changeguard.db PORT=8000
WORKDIR /app
COPY backend/ backend/
RUN pip install --no-cache-dir -e "./backend[server]"
COPY qnx/configs/ qnx/configs/
COPY qnx/experiments/ qnx/experiments/
COPY examples/ examples/
COPY evidence/ evidence/
COPY --from=ui /app/frontend/dist frontend/dist
RUN useradd --create-home --uid 10001 changeguard
USER changeguard
EXPOSE 8000
CMD ["sh", "-c", "changeguard serve --host 0.0.0.0 --port ${PORT}"]
