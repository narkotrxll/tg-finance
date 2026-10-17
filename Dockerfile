# syntax=docker/dockerfile:1

# ---- Build stage: compile TypeScript and the native SQLite module ----
FROM node:22-bookworm-slim AS build
WORKDIR /app

# better-sqlite3 compiles a native addon during install
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY packages/core/package.json ./packages/core/
RUN npm ci

COPY tsconfig.json ./
COPY packages ./packages
COPY src ./src
COPY webapp ./webapp
RUN npm run build && npm prune --omit=dev

# ---- Runtime stage ----
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    DATABASE_URL=/app/data/finance.db
WORKDIR /app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# The shared budget engine (node_modules/@bublik/core links here)
COPY --from=build /app/packages/core/package.json ./packages/core/
COPY --from=build /app/packages/core/dist ./packages/core/dist
COPY package.json ./
COPY scripts/docker/entrypoint.sh /usr/local/bin/tg-finance-entrypoint

# A font with Cyrillic for the spending chart, which is drawn locally
RUN apt-get update \
  && apt-get install -y --no-install-recommends fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/*

RUN chmod +x /usr/local/bin/tg-finance-entrypoint \
  && mkdir -p /app/data \
  && chown node:node /app/data

# Database, encryption key file
VOLUME ["/app/data"]

ENTRYPOINT ["tg-finance-entrypoint"]
CMD ["node", "dist/index.js"]
