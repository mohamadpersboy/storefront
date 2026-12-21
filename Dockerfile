# syntax=docker/dockerfile:1

# Docker Phase 1 — Next.js standalone image.
# Node 24 (Active/maintenance LTS line supported by Next 16.3 and Mongoose 9;
# package requirement: Node >=20.19). glibc (Debian) image is used because
# sharp ships prebuilt glibc binaries.
# Pinned by digest (resolved in CI on 2026-11-29). Bump deliberately; OS packages are patched in the runner stage.
ARG NODE_IMAGE=node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530

# ── deps: install from lockfile only ──────────────────────────────
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ── builder ───────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Public, non-secret build-time values. NEXT_PUBLIC_* is inlined into the
# client bundle at build time, so the real public values must be passed
# with --build-arg by CI. Defaults are harmless dummies.
ARG NEXT_PUBLIC_NESHAN_API_KEY=dummy-public-key
ARG NEXT_PUBLIC_APP_URL=http://localhost:3000
# F1 (Staging only): pass --build-arg ISR_FLUSH_TO_DISK=0 to build the read-only test image.
# No default on purpose: when the arg is not given, the variable does not exist and the
# normal (Production) build is unchanged. ARG is visible to RUN as an env var; it is not
# copied to the runner stage.
ARG ISR_FLUSH_TO_DISK
ARG FTP_PUBLIC_BASE_URL=https://media.saghatchi.ir
ARG NEXT_PUBLIC_MEDIA_BASE_URL=${FTP_PUBLIC_BASE_URL}

# Dummy server-side values so `next build` can load src/config/env.ts.
# They exist only in this build stage (ENV here is not copied to the
# runner stage). No real secret is ever used or needed.
ENV NEXT_TELEMETRY_DISABLED=1 \
    DOCKER_BUILD=1 \
    NEXT_PUBLIC_NESHAN_API_KEY=${NEXT_PUBLIC_NESHAN_API_KEY} \
    NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL} \
    NEXT_PUBLIC_MEDIA_BASE_URL=${NEXT_PUBLIC_MEDIA_BASE_URL} \
    MONGODB_URI=mongodb://127.0.0.1:1/build_dummy \
    AUTH_SECRET=build-dummy-auth-secret-0000000000000000 \
    OTP_HASH_SECRET=build-dummy-otp-secret-00000000000000000 \
    FTP_HOST=build-dummy \
    FTP_PORT=21 \
    FTP_USER=build-dummy \
    FTP_PASSWORD=build-dummy \
    FTP_ROOT_DIR=/build-dummy \
    FTP_PUBLIC_BASE_URL=${FTP_PUBLIC_BASE_URL} \
    SMS_IR_API_KEY=build-dummy \
    SMS_IR_LINE_NUMBER=build-dummy \
    SMS_IR_OTP_TEMPLATE_ID=build-dummy \
    ZARINPAL_MERCHANT_ID=build-dummy \
    ZARINPAL_MODE=sandbox
RUN npm run build

# ── runner ────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    ISR_STRICT=1
# ISR_STRICT=1: runtime only (runner stage). A real MongoDB error during
# ISR regeneration is re-thrown, so Next.js keeps the last good page.
# The builder stage does not set it, so the build works without MongoDB.

# Security (Trivy): patch OS packages. The runtime only needs `node`, so drop
# npm, npx, corepack and yarn from the image. They are unused and carry their own CVEs.
# APT_REFRESH changes daily (set by CI). Without it, the GHA layer cache reuses an old
# `apt-get upgrade` layer and a new OS CVE stays in the image although a fix exists.
ARG APT_REFRESH=unset
RUN apt-get update \
 && apt-get -y --no-install-recommends upgrade \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg

RUN groupadd --system --gid 1001 nodejs \
 && useradd --system --uid 1001 --gid nodejs --home-dir /app nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# Writable path for ISR / Next.js cache (owned by the non-root user).
RUN mkdir -p /app/.next/cache && chown -R nextjs:nodejs /app/.next

USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
