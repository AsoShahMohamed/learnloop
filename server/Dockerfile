# ---------------------------------------------------------------------------
# Stage 1: build — install ALL deps (incl. dev), generate Prisma client,
# compile TypeScript to dist/
# ---------------------------------------------------------------------------
FROM node:22-alpine AS build

# Alpine ships without the openssl package; Prisma needs it to detect the
# libssl flavor when generating/running its engines.
RUN apk add --no-cache openssl

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
RUN npx prisma generate

COPY tsconfig*.json nest-cli.json ./
COPY src ./src
RUN npm run build

# ---------------------------------------------------------------------------
# Stage 2: production — prod deps only, compiled output, non-root user.
# The `prisma` CLI ships as a production dependency on purpose: the container
# applies the schema (prisma db push) on boot before starting the API.
# ---------------------------------------------------------------------------
FROM node:22-alpine AS production

# openssl again: the entrypoint runs `prisma db push` at boot, and the query
# engine needs libssl detection to pick its linux-musl-openssl-3.0.x binary.
RUN apk add --no-cache openssl

ENV NODE_ENV=production
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY prisma ./prisma
RUN npx prisma generate

COPY --from=build /app/dist ./dist
COPY docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh && chown -R node:node /app

# Run as the unprivileged `node` user that ships with the official image
USER node

EXPOSE 3001

ENTRYPOINT ["./docker-entrypoint.sh"]
