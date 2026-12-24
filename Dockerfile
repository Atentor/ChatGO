FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts proxy-routes.ts browser-session-proxy.ts session-server.ts ./
COPY src/ ./src/
COPY assets/ ./assets/
COPY public/ ./public/
COPY LICENSE ./
RUN npm run build
RUN node proxy-routes.ts > /tmp/proxy-allowlist.caddy

FROM caddy:2-alpine AS caddy
FROM node:24-alpine
ENV CHATGO_PORT=8080
ENV XDG_CONFIG_HOME=/config XDG_DATA_HOME=/data
RUN apk add --no-cache ca-certificates && mkdir -p /run/chatgo
COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /tmp/proxy-allowlist.caddy /etc/caddy/proxy-allowlist.caddy
COPY browser-session-proxy.ts session-server.ts /app/
COPY docker-entrypoint.sh /usr/local/bin/chatgo-entrypoint
COPY --from=build /app/dist/ /srv/
EXPOSE 8080
ENTRYPOINT ["/bin/sh", "/usr/local/bin/chatgo-entrypoint"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
