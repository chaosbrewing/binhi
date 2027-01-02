# syntax=docker/dockerfile:1
# BINHI: one image for any host that runs standard containers. Nothing here names a provider.
# Build:  docker build -t binhi:<commit> .
# The base image is pinned by digest; change the tag and the digest together.
ARG NODE_IMAGE=node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e

# ---- all dependencies, from the lockfile ----
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
COPY package.json package-lock.json ./
# Optional: a build behind a TLS-inspecting proxy passes its CA with --secret id=extra_ca,src=<file>.
# It is used for this step only and is never stored in a layer.
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca npm_config_cafile=/run/secrets/extra_ca; fi; \
    npm ci --no-audit --no-fund

# ---- build the client and the server ----
FROM deps AS build
COPY tsconfig.json tsconfig.server.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
RUN npm run build

# ---- production dependencies only ----
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca npm_config_cafile=/run/secrets/extra_ca; fi; \
    npm ci --omit=dev --no-audit --no-fund

# ---- what runs ----
FROM ${NODE_IMAGE} AS runtime
ARG SOURCE_COMMIT=unknown
LABEL org.opencontainers.image.title="BINHI" \
      org.opencontainers.image.source="https://github.com/chaosbrewing/binhi" \
      org.opencontainers.image.revision="${SOURCE_COMMIT}"
ENV NODE_ENV=production \
    BINHI_PORT=4100
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json ./
COPY migrations ./migrations
COPY public/binhi-runtime.js ./public/binhi-runtime.js
COPY --from=build /app/dist ./dist
# The image's own unprivileged user. The app writes nothing to its filesystem: media and published pages live in PostgreSQL.
USER node
EXPOSE 4100
# Readiness: the server answers and can reach its database.
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.BINHI_PORT||4100)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/server/start.js"]
