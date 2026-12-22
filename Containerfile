FROM docker.io/library/node:24-bookworm-slim AS web
WORKDIR /src
ENV NEXT_TELEMETRY_DISABLED=1
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web ./
RUN npm run build

FROM docker.io/library/python:3.14-slim
COPY --from=ghcr.io/astral-sh/uv:0.14 /uv /usr/local/bin/uv
WORKDIR /app
ENV PATH=/app/.venv/bin:$PATH PYTHONDONTWRITEBYTECODE=1
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project --no-cache
COPY lifelog ./lifelog
COPY migrations ./migrations
COPY --from=web /src/out ./web
ENTRYPOINT ["uvicorn","--factory","lifelog.api.app:create_app","--uds","/run/lifelog/web.sock","--no-access-log"]
