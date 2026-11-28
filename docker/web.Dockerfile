# apps/web (Next.js). Unlike api/worker, the `production` target here does
# run a real build step (`next build` needs a compiled output to `next
# start`) — internal @vehicles-marketplace/* packages are still consumed as
# raw TS source via Next's `transpilePackages` (see next.config.ts), so the
# whole workspace still needs to be present, not just apps/web.
FROM node:22-alpine AS base
WORKDIR /repo
RUN corepack enable

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml turbo.json ./
COPY apps ./apps
COPY packages ./packages
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN pnpm install --frozen-lockfile

FROM base AS dev
ENV NODE_ENV=development
EXPOSE 3000
CMD ["pnpm", "--filter", "@vehicles-marketplace/web", "dev"]

FROM base AS production
ENV NODE_ENV=production
# Next.js inlines NEXT_PUBLIC_* vars into the client bundle at build time —
# docker-compose.yml passes this through as a build arg (Plan 07), sourced
# from whatever --env-file was given to `docker compose` (Local/Test/
# Production all set it the same way `DATABASE_URL` etc. already are).
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
ARG APP_URL
ENV APP_URL=${APP_URL}
RUN pnpm --filter @vehicles-marketplace/web build
EXPOSE 3000
CMD ["pnpm", "--filter", "@vehicles-marketplace/web", "start"]
