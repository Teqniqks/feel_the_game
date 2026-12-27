# Multi-stage production Dockerfile for Feel the Game (Bun + Astro SSR)
FROM oven/bun:1-slim AS builder
WORKDIR /app

COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile || bun install

COPY . .
ENV ASTRO_TELEMETRY_DISABLED=1
RUN bun run build

FROM oven/bun:1-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080
ENV FTG_DATA_DIR=/data
ENV FTG_SECURE_COOKIES=true

# Create persistent data directory owned by non-root bun user
RUN mkdir -p /data && chown -R bun:bun /data

COPY --from=builder --chown=bun:bun /app/dist ./dist
COPY --from=builder --chown=bun:bun /app/node_modules ./node_modules
COPY --from=builder --chown=bun:bun /app/package.json ./package.json
COPY --from=builder --chown=bun:bun /app/src/data ./src/data
COPY --from=builder --chown=bun:bun /app/public ./public

USER bun
EXPOSE 8080

# Mount a persistent volume at /data so /admin edits & uploaded photos survive redeploys
VOLUME ["/data"]

CMD ["bun", "./dist/server/entry.mjs"]
