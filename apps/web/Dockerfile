# =============================================================================
# Web asuka (Next.js) — image de production (SP9-T3, deployment.md §3)
#   docker build -f apps/web/Dockerfile -t asuka-web .
# Build webpack obligatoire (monorepo PnP — Turbopack ne résout pas les zip,
# voir architecture.md §2) : le script build d'@repo/web est déjà
# `next build --webpack`.
# =============================================================================
FROM node:20-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY . .
RUN yarn install --immutable
RUN yarn workspace @repo/web build

FROM base AS production
COPY . .
RUN yarn install --immutable
COPY --from=build /app/apps/web/.next ./apps/web/.next
COPY --from=build /app/apps/web/public ./apps/web/public
ENV NODE_ENV=production
EXPOSE 3000
CMD ["yarn", "workspace", "@repo/web", "start"]
