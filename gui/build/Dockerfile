# All-in-one Dockerfile for building the GUI

ARG GO_BASE_IMAGE=golang:1.26.10
ARG NODE_BASE_IMAGE=node:24.11.1
ARG RUST_BASE_IMAGE=rust:1.96
ARG NGINX_BASE_IMAGE=nginx:1.27

################################################################################

FROM ${NODE_BASE_IMAGE} AS node-base

FROM ${RUST_BASE_IMAGE} AS resvg-builder

WORKDIR /app/tools/resvg-wasm
COPY tools/resvg-wasm .
RUN rustup target add wasm32-unknown-unknown && ./build.sh

FROM ${GO_BASE_IMAGE} AS go-builder

ARG GOPROXY

# The WASM build runs Node.js to generate the import manifests.
COPY --from=node-base /usr/local/bin/node /usr/local/bin/node

WORKDIR /app
COPY tools ./tools
COPY gui ./gui
COPY --from=resvg-builder /app/tools/resvg-wasm/pkg ./tools/resvg-wasm/pkg

# Build WASM
WORKDIR /app/gui
RUN RESVG_WASM_SKIP_BUILD=1 ./build-wasm.sh

################################################################################

FROM node-base AS frontend-builder

WORKDIR /app/gui

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ../
COPY gui/package.json .
COPY tools/hosthttp/package.json ../tools/hosthttp/
COPY tools/spxls/package.json ../tools/spxls/
COPY tools/tutorial/package.json ../tools/tutorial/
COPY gui/public ./public
COPY gui/link-spx.sh .
COPY gui/build-tutorial-books.sh .
ARG NPM_CONFIG_REGISTRY
# pnpm reads npm config from lowercase npm_config_* environment variables.
ENV npm_config_registry=${NPM_CONFIG_REGISTRY}
RUN corepack enable && pnpm install --frozen-lockfile

COPY gui .
COPY tools/hosthttp/host.ts ../tools/hosthttp/
COPY tools/spxls ../tools/spxls
COPY tools/tutorial ../tools/tutorial
COPY docs ../docs
COPY tutorial ../tutorial
# Copy assets (with wasm)
COPY --from=go-builder /app/gui/src/assets /app/gui/src/assets

ARG VITE_MODE

ENV NODE_OPTIONS=--max-old-space-size=4096
RUN pnpm run build

################################################################################

FROM ${NGINX_BASE_IMAGE}

COPY --from=frontend-builder /app/gui/dist /usr/share/nginx/html
COPY gui/build/nginx.conf /etc/nginx/conf.d/default.conf

# Validate Nginx configuration
RUN nginx -t

# Compress WASM files for gzip_static
RUN find /usr/share/nginx/html -name "*.wasm" -print0 | xargs -0 -r -P 4 -n 1 gzip -6 -k

EXPOSE 80

WORKDIR /app

CMD ["nginx", "-g", "daemon off;"]
