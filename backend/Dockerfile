# ── Base ─────────────────────────────────────────────────────────────
FROM node:20-alpine AS base
WORKDIR /app
RUN apk add --no-cache \
    python3 \
    py3-pip \
    make \
    g++ \
    linux-headers
COPY package*.json ./
RUN npm ci --legacy-peer-deps

# ── Development (hot-reload) ─────────────────────────────────────────
FROM base AS dev
COPY tsconfig.json ./
COPY src ./src
EXPOSE 4000 4001

# ── Build ────────────────────────────────────────────────────────────
FROM base AS build
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ── API production target ─────────────────────────────────────────────
FROM node:20-alpine AS api
WORKDIR /app
RUN apk add --no-cache python3 py3-pip make g++ linux-headers
COPY package*.json ./
RUN npm ci --omit=dev --legacy-peer-deps
COPY --from=build /app/dist ./dist
EXPOSE 4000
CMD ["node", "dist/api/index.js"]

# ── Signaling production target ─────────────────────────────────────────────────────
FROM node:20-alpine AS signaling
WORKDIR /app
RUN apk add --no-cache python3 py3-pip make g++ linux-headers
COPY package*.json ./
RUN npm ci --omit=dev --legacy-peer-deps
COPY --from=build /app/dist ./dist
EXPOSE 4001
CMD ["node", "dist/signaling/index.js"]
