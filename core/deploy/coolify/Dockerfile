# Production image, built and run by Coolify (docs/architecture-hosting.md).
# Coolify passes every environment variable marked "Available at Buildtime" to
# the build as an ARG. The build needs DATABASE_URL only because Prisma's config
# reads it (the build never connects: "Deploying" in docs/rules-backend.md),
# plus the NEXT_PUBLIC_* values, which are inlined into the browser bundle.
# Secrets are runtime only: never mark one "Available at Buildtime".
#
# Debian (glibc), not Alpine: native packages (Prisma's engines, canvas, sharp)
# ship glibc binaries first.

FROM node:24-bookworm-slim AS base
# openssl: Prisma's engines. curl: Coolify's health check and scheduled tasks.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV TZ=UTC
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS build
# What the build reads, declared so a plain `docker build --build-arg` works too.
# They stay in this stage: the final image doesn't carry them. Add one ARG per
# NEXT_PUBLIC_* variable the app uses.
ARG DATABASE_URL
ARG NEXT_PUBLIC_APP_URL
# Baked into the build: keep it fixed in Coolify, or every deploy breaks the
# Server Actions of tabs opened before it
ARG NEXT_SERVER_ACTIONS_ENCRYPTION_KEY
# The whole source before installing, so install scripts (postinstall, prepare,
# native packages) find what they expect. Dev dependencies are needed to build
# (TypeScript, Tailwind, the Prisma CLI), even when NODE_ENV=production arrives
# as a build variable. On pnpm or yarn, swap in its lockfile and install command.
COPY . .
RUN npm ci --include=dev
RUN npx prisma generate
RUN npm run build
# The build cache is no use at runtime
RUN rm -rf .next/cache

FROM base AS run
ENV NODE_ENV=production
ENV PORT=3000
# The whole app, dev dependencies included: the container runs the Prisma CLI
# as it starts, and a page that reads a file at request time finds it.
COPY --from=build --chown=node:node /app ./
USER node
EXPOSE 3000
# Migrate, then serve. scripts/migrate-on-start.mjs applies this image's
# migrations before next start; if they fail it exits 1, the container never
# passes Coolify's health check, and the old container keeps serving. exec makes
# next start PID 1, so it gets Docker's stop signal.
CMD ["sh", "-c", "node scripts/migrate-on-start.mjs && exec node_modules/.bin/next start -H 0.0.0.0 -p 3000"]
