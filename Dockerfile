# syntax=docker/dockerfile:1.7
#
# Production image: the React bundle built by Node, served by the Axum binary.
#
#   docker build -t portal .
#   docker run --rm -p 3000:3000 \
#     -e DATABASE_URL='postgres://portal:secret@host.docker.internal:5432/portal' \
#     -e ADMIN_USERNAME=admin -e ADMIN_PASSWORD='change-me' \
#     -v portal-uploads:/app/uploads \
#     portal
#
# Requires BuildKit (default in modern Docker) for the npm cache mount below.
#
# Separate stages, because the frontend and the backend need entirely different
# toolchains and neither belongs in the runtime image. The wasm toolchain the
# Leptos version needed — cargo-leptos, wasm-bindgen-cli and a version-pinned
# wasm-opt — is gone with it: the browser now gets plain JavaScript.
#
# Schema migrations are compiled into the binary and applied on startup, so no
# migration step is needed here. Likewise no DATABASE_URL at build time: the
# project uses sqlx's runtime-checked queries, not the compile-time `query!`
# macros, so nothing touches a database while building.

# Each base image is pinned by digest as well as by tag: a tag moves when its
# maintainers rebuild it, so the same commit could otherwise build a different
# image next week. The tag says what it is; the digest is what is used. To
# update, bump both together (Renovate and Dependabot understand this form).
ARG NODE_IMAGE=node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
ARG RUST_IMAGE=rust:1.96-bookworm@sha256:a339861ae23e9abb272cea45dfafde21760d2ce6577a70f8a926153677902663
ARG RUNTIME_IMAGE=debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
ARG CARGO_CHEF_VERSION=0.1.78

# ---------------------------------------------------------------------------
# Stage 1: the frontend bundle
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS frontend

WORKDIR /build/frontend

# Manifests first, so `npm ci` is re-run only when the dependencies actually
# change and not on every source edit.
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm,sharing=locked \
    npm ci

COPY frontend/ ./
# `npm run build` is `tsc -b && vite build`: a type error fails the image
# rather than shipping a bundle nobody type-checked.
RUN npm run build

# ---------------------------------------------------------------------------
# Stage 2: the server binary
# ---------------------------------------------------------------------------
# cargo-chef splits the build in two so the dependencies get a layer of their
# own: `prepare` reduces the workspace to a recipe (manifests and lock file
# only), `cook` builds just the dependencies from it, and only then are the
# sources copied in. A source edit leaves the recipe unchanged, so the cooked
# layer is reused and only the workspace's own crates recompile — which with
# `lto = true` and `codegen-units = 1` is the difference between a few minutes
# and all of it. Unlike a `target/` cache mount, a layer survives in CI's GHA
# cache, where cache mounts are thrown away with the runner.
#
# `--locked` everywhere: Cargo.lock is what CI tested, and without the flag
# cargo would quietly re-resolve it if it disagreed with a manifest.
FROM ${RUST_IMAGE} AS chef
ARG CARGO_CHEF_VERSION
RUN cargo install cargo-chef --locked --version ${CARGO_CHEF_VERSION}
WORKDIR /build/backend

FROM chef AS planner
COPY backend/ ./
RUN cargo chef prepare --recipe-path recipe.json

FROM chef AS backend
COPY --from=planner /build/backend/recipe.json recipe.json
RUN cargo chef cook --release --locked --recipe-path recipe.json
COPY backend/ ./
RUN cargo build --release --locked

# ---------------------------------------------------------------------------
# Stage 3: runtime
# ---------------------------------------------------------------------------
# bookworm-slim matches the builder's glibc. The binary needs no OpenSSL: sqlx
# is built against rustls, so ca-certificates is the only TLS dependency (used
# when DATABASE_URL points at a Postgres that requires TLS).
FROM ${RUNTIME_IMAGE} AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN useradd --system --uid 10001 --create-home --home-dir /app \
            --shell /usr/sbin/nologin portal

WORKDIR /app

COPY --from=backend  --chown=portal:portal /build/backend/target/release/portal /app/portal
COPY --from=frontend --chown=portal:portal /build/frontend/dist                 /app/static

# Uploaded images must outlive the container — mount a volume over this path.
RUN mkdir -p /app/uploads && chown portal:portal /app/uploads
VOLUME ["/app/uploads"]

USER portal

# STATIC_DIR is resolved relative to WORKDIR, hence /app/static. BIND_ADDR is
# 0.0.0.0, not the 127.0.0.1 used for local dev: a loopback bind inside a
# container is unreachable from the host.
#
# No CORS_ORIGINS: the SPA is served from this same origin, so there is no
# cross-origin request to allow. Setting it here would only widen what the
# session cookie travels to.
ENV BIND_ADDR=0.0.0.0:3000 \
    STATIC_DIR=static \
    UPLOADS_DIR=/app/uploads \
    MAX_UPLOAD_BYTES=5242880 \
    MAX_DOCX_BYTES=104857600 \
    RUST_LOG=info

# Supplied at run time, never baked in:
#   DATABASE_URL     (required — the app panics on startup without it)
#   ADMIN_USERNAME / ADMIN_PASSWORD  (seed admin, only used while `users` is empty)
#   SECURE_COOKIE=1  (behind TLS — see DEPLOY.md)
#   TELEGRAM_BOT_TOKEN  (optional — enables Telegram notifications)
#   PUBLIC_BASE_URL     (optional — clickable links in those notifications)

EXPOSE 3000

# The binary probes itself (`portal healthcheck`, see backend/src/healthcheck.rs):
# GET /api/health on BIND_ADDR, no curl needed. The health route does not touch
# the database, so this says the server is up, not that Postgres is. The start
# period covers the migrations applied on startup.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD ["/app/portal", "healthcheck"]

CMD ["/app/portal"]
