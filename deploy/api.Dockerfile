# AEGIS-TRC API service: FAIR engine runs and FX refresh. Bundled to one file; no dev dependencies at runtime.
FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN pnpm run build:server

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/dist-server/main.mjs ./main.mjs
USER node
EXPOSE 4000
CMD ["node", "main.mjs"]
