# Merchant portal as a standalone Node server. Everything deployment-specific (GraphQL endpoint,
# Hasura secret, Firebase project, LICENSE_MODE, ORIGIN, ...) is read from env vars at runtime, so
# the same image serves every deployment.
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /app
ENV npm_config_store_dir=/pnpm/store
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile
COPY . .
# Build, then drop dev dependencies so node_modules holds only what the server needs at runtime.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store SVELTE_ADAPTER=node pnpm build \
    && pnpm prune --prod --ignore-scripts

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY package.json ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
    CMD wget -q --spider http://127.0.0.1:3000/ || exit 1
CMD ["node", "build"]
