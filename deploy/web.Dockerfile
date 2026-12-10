# Builds the Vite front end and serves it with nginx, which also fronts GoTrue and PostgREST
# so the browser talks to a single origin (/auth/v1, /rest/v1).
FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN pnpm exec vite build

FROM nginx:1.27-alpine
COPY deploy/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
# nginx's entrypoint renders templates with envsubst; only our variable is substituted.
ENV NGINX_ENVSUBST_FILTER=^SUPABASE_ANON_KEY$
EXPOSE 8080
