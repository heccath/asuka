# =============================================================================
# API asuka — image de production (SP9-T3, deployment.md §3)
#   docker build -f apps/api/Dockerfile -t asuka-api .
# Monorepo Yarn 4 PnP : on copie le dépôt, on installe (--immutable, résolution
# PnP) puis on build @repo/api (tsc). L'installation au runtime réutilise le
# cache copié (pas de réseau nécessaire au démarrage).
# =============================================================================
FROM node:20-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY . .
RUN yarn install --immutable
RUN yarn workspace @repo/api build

FROM base AS production
COPY . .
RUN yarn install --immutable
COPY --from=build /app/apps/api/dist ./apps/api/dist
ENV NODE_ENV=production
EXPOSE 4000
# start = node dist/index.js (apps/api/package.json)
CMD ["node", "apps/api/dist/index.js"]
