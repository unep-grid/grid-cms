FROM rust:1.92-alpine AS backend
RUN apk add --no-cache musl-dev gcc
WORKDIR /build
COPY server/Cargo.* ./
COPY server/src src
RUN cargo build --release --locked && strip target/release/gridcms

FROM node:24-alpine AS deps
WORKDIR /app
COPY package*.json ./
COPY packages/server/package.json packages/server/
COPY packages/static/package.json packages/static/
COPY packages/cms/package.json packages/cms/
COPY examples/site/package.json examples/site/

FROM scratch AS website-design
COPY examples/site/ /

FROM deps AS web
RUN npm ci --no-audit --no-fund
COPY . .
COPY --from=website-design /templates examples/site/templates/
COPY --from=website-design /public examples/site/public/
COPY --from=website-design /islands examples/site/islands/
COPY --from=website-design /embeds.ts /stories.ts /gridcms.config.ts examples/site/
RUN npm run build && npm run build:islands -w examples/site

FROM deps AS runtime-deps
RUN npm ci --omit=dev -w @fxi/gridcms-server -w example-site --no-audit --no-fund

FROM node:24-alpine
RUN apk add --no-cache git ca-certificates && mkdir -p /app/.data && chown node:node /app/.data
WORKDIR /app
LABEL org.opencontainers.image.source="https://github.com/unep-grid/grid-cms"
ENV NODE_ENV=production DATA_DIR=/app/.data
COPY --from=backend /build/target/release/gridcms /usr/local/bin/
COPY --from=runtime-deps /app/ ./
COPY packages/static/src packages/static/src
COPY packages/server/src packages/server/src
COPY --from=web /app/examples/site/ examples/site/
COPY --from=web /app/packages/cms/dist packages/cms/dist
USER node
EXPOSE 8080 8081
ENTRYPOINT ["gridcms"]
