# ====== Base ======
FROM node:20-alpine AS base
RUN corepack enable && corepack prepare yarn@4 --activate
WORKDIR /app

# ====== Dependencies ======
FROM base AS deps
COPY yarn.lock package.json ./
COPY apps/api/package.json ./apps/api/
COPY packages/*/package.json ./packages/
RUN yarn install --frozen-lockfile

# ====== Development ======
FROM base AS development
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY . .
WORKDIR /app/apps/api
ENV PORT=4000
EXPOSE 4000
CMD ["yarn", "dev"]

# ====== Builder ======
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY . .
RUN yarn turbo build --filter=@repo/api

# ====== Production ======
FROM node:20-alpine AS production
RUN corepack enable && corepack prepare yarn@4 --activate
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4000

COPY --from=builder /app/apps/api/dist ./dist
COPY --from=builder /app/apps/api/package.json ./

RUN yarn install --production --frozen-lockfile

EXPOSE 4000
CMD ["node", "dist/index.js"]
