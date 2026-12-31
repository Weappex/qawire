# Stage 1: Build all workspace packages
FROM --platform=$BUILDPLATFORM node:22-alpine AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@12.14.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/core/package.json packages/core/
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/
COPY packages/cli/package.json packages/cli/
COPY packages/mcp/package.json packages/mcp/
COPY packages/sdk/package.json packages/sdk/

RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

# Stage 2: Production Runner
FROM node:22-alpine AS runner
WORKDIR /app

LABEL org.opencontainers.image.source="https://github.com/Weappex/qawire" \
      org.opencontainers.image.description="Local-first REST, gRPC, WebSocket/SignalR & Load Testing platform with 47 Zero-LLM MCP tools" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later"

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4700 \
    DATABASE_PATH=/app/data/qawire.db \
    QAWIRE_ALLOW_UNAUTHENTICATED=true \
    ENABLE_SAMPLE_STORE=true \
    NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@12.14.0 --activate

COPY --from=builder /app/package.json /app/pnpm-lock.yaml /app/pnpm-workspace.yaml ./
COPY --from=builder /app/packages/shared/dist packages/shared/dist
COPY --from=builder /app/packages/shared/package.json packages/shared/
COPY --from=builder /app/packages/core/dist packages/core/dist
COPY --from=builder /app/packages/core/package.json packages/core/
COPY --from=builder /app/packages/server/dist packages/server/dist
COPY --from=builder /app/packages/server/package.json packages/server/
COPY --from=builder /app/packages/cli/dist packages/cli/dist
COPY --from=builder /app/packages/cli/package.json packages/cli/
COPY --from=builder /app/packages/mcp/dist packages/mcp/dist
COPY --from=builder /app/packages/mcp/package.json packages/mcp/
COPY --from=builder /app/packages/sdk/dist packages/sdk/dist
COPY --from=builder /app/packages/sdk/package.json packages/sdk/
COPY --from=builder /app/packages/web/.next packages/web/.next
COPY --from=builder /app/packages/web/next.config.mjs packages/web/
COPY --from=builder /app/packages/web/package.json packages/web/
COPY --from=builder /app/configs configs

RUN pnpm install --prod --frozen-lockfile && mkdir -p data

VOLUME ["/app/data"]
EXPOSE 4700 3005

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "Promise.all([fetch('http://127.0.0.1:4700/api/health'), fetch('http://127.0.0.1:3005')]).then(([a, b]) => process.exit(a.ok && b.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["sh", "-c", "node packages/server/dist/index.js & SERVER_PID=$!; pnpm --filter @qawire/web start & WEB_PID=$!; trap 'kill -TERM $SERVER_PID $WEB_PID 2>/dev/null || true' INT TERM; wait $SERVER_PID $WEB_PID"]
