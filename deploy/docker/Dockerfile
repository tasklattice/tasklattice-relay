FROM alpine:3.22 AS openshell-cli
ARG TARGETARCH
ARG OPENSHELL_VERSION=0.1.11
RUN apk add --no-cache ca-certificates curl tar \
    && case "${TARGETARCH}" in \
      amd64) asset="openshell-x86_64-unknown-linux-musl.tar.gz"; checksum="2e967c253b3dcd1a2e8a46d1fba87204e47959c3afa4bea5bd53d48e57481c00" ;; \
      arm64) asset="openshell-aarch64-unknown-linux-musl.tar.gz"; checksum="d1aa7dc4c729ca40eece0491405120c545bc3e23150623a76c53ac3711e007b8" ;; \
      *) echo "Unsupported architecture: ${TARGETARCH}" >&2; exit 1 ;; \
    esac \
    && curl --fail --location --retry 5 \
      --output /tmp/openshell.tar.gz \
      "https://github.com/ai-openshell/openshell/releases/download/v${OPENSHELL_VERSION}/${asset}" \
    && echo "${checksum}  /tmp/openshell.tar.gz" | sha256sum -c - \
    && tar -xzf /tmp/openshell.tar.gz -C /usr/local/bin openshell \
    && chmod 0755 /usr/local/bin/openshell

FROM alpine:3.22 AS helm-cli
ARG TARGETARCH
ARG HELM_VERSION=3.19.0
RUN apk add --no-cache ca-certificates curl tar \
    && curl --fail --location --retry 5 \
      --output /tmp/helm.tar.gz \
      "https://get.helm.sh/helm-v${HELM_VERSION}-linux-${TARGETARCH}.tar.gz" \
    && tar -xzf /tmp/helm.tar.gz -C /tmp \
    && install -m 0755 "/tmp/linux-${TARGETARCH}/helm" /usr/local/bin/helm

FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential python3 \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY apps/control/package.json apps/control/package.json
COPY apps/builtin-agents/package.json apps/builtin-agents/package.json
COPY apps/expert-agent-runtime/package.json apps/expert-agent-runtime/package.json
COPY packages/openshell-runner/package.json packages/openshell-runner/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN --mount=type=cache,target=/root/.npm \
    npm_config_fetch_retries=5 \
    npm_config_fetch_retry_maxtimeout=120000 \
    npm ci --include=optional

FROM dependencies AS build-source
COPY tsconfig.base.json ./
COPY apps ./apps
COPY artifacts ./artifacts
COPY docs ./docs
COPY packages ./packages
COPY scripts/validate-prisma-migrations.mjs ./scripts/validate-prisma-migrations.mjs
# Control imports the expert runtime package; compile it as a library, but do
# not build Runner/demo applications or any of their container images.
FROM build-source AS expert-runtime-build
RUN npm run build --workspace @tali/contracts \
    && npm run build --workspace @tali/expert-agent-runtime \
    && npm run build --workspace @tali/runner

FROM expert-runtime-build AS control-build
RUN npm run build --workspace @tali/control

FROM control-build AS build
RUN npm run build --workspace @tali/builtin-agents

FROM dependencies AS production-dependencies
RUN npm prune --omit=dev

FROM node:22-bookworm-slim AS control
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    TALI_HELM_CHART=/opt/tali/helm/tali-relay.tgz \
    HELM_CACHE_HOME=/tmp/helm/cache \
    HELM_CONFIG_HOME=/tmp/helm/config \
    HELM_DATA_HOME=/tmp/helm/data
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git openssl openssh-client poppler-utils tar \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 tali \
    && useradd --uid 10001 --gid 10001 --home-dir /tmp --no-create-home --shell /bin/sh tali
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=helm-cli /usr/local/bin/helm /usr/local/bin/helm
COPY --from=openshell-cli /usr/local/bin/openshell /usr/local/bin/openshell
COPY package.json package-lock.json ./
COPY apps/control/package.json apps/control/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY --from=control-build /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=control-build /app/apps/control/prisma ./apps/control/prisma
COPY --from=control-build /app/apps/control/prisma.config.ts ./apps/control/prisma.config.ts
COPY --from=control-build /app/apps/control/server/infra/config ./apps/control/server/infra/config
COPY --from=control-build /app/apps/control/.output ./apps/control/.output
COPY --from=control-build /app/artifacts/skills/vendor ./artifacts/skills/vendor
COPY dist/control-plane-chart/tali-relay.tgz /opt/tali/helm/tali-relay.tgz
# Control and Worker share this image; only Worker installs Project charts.
COPY dist/worker-charts/openshell.tgz /opt/tali/helm/openshell.tgz
COPY --chmod=0555 scripts/project-openshell-owner.mjs /app/scripts/project-openshell-owner.mjs
# Credential bootstrap code ships with the image; the Chart only mounts its spec.
COPY --chmod=0555 scripts/credential-bootstrap/bootstrap-secrets.mjs /app/scripts/credential-bootstrap/bootstrap-secrets.mjs
USER 10001
# COPY --chmod also sets newly created parent directories. Validate the shipped
# entrypoint as the actual non-root user so inaccessible parents fail the build.
RUN node --check /app/scripts/credential-bootstrap/bootstrap-secrets.mjs \
    && node --input-type=module -e 'import { LRUCache } from "lru-cache"; import { createParser } from "eventsource-parser"; import { parseFlatSsoGroupName } from "@tali/contracts"; if (typeof LRUCache !== "function" || typeof createParser !== "function" || typeof parseFlatSsoGroupName !== "function") process.exit(1);'
EXPOSE 8080
CMD ["node", "apps/control/.output/server/index.mjs"]

FROM node:22-bookworm-slim AS tali-builtin-agent
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git \
    && rm -rf /var/lib/apt/lists/*
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY apps/builtin-agents/package.json apps/builtin-agents/package.json
COPY apps/expert-agent-runtime/package.json apps/expert-agent-runtime/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY --from=build /app/apps/builtin-agents/dist ./apps/builtin-agents/dist
COPY --from=build /app/apps/expert-agent-runtime/dist ./apps/expert-agent-runtime/dist
COPY --from=build /app/packages/contracts/dist ./packages/contracts/dist
USER node
EXPOSE 3000
ENTRYPOINT ["node", "apps/builtin-agents/dist/index.js"]
CMD ["mcp"]

FROM node:22-bookworm-slim AS expert-agent-runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080
WORKDIR /app
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY packages/contracts/package.json ./packages/contracts/package.json
COPY --from=expert-runtime-build /app/packages/contracts/dist ./packages/contracts/dist
COPY apps/expert-agent-runtime/package.json ./apps/expert-agent-runtime/package.json
COPY --from=expert-runtime-build /app/apps/expert-agent-runtime/dist ./apps/expert-agent-runtime/dist
USER node
EXPOSE 8080
CMD ["node", "apps/expert-agent-runtime/dist/server.js"]
