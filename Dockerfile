FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY src/ ./src/
COPY assets/ ./assets/
COPY public/ ./public/
RUN npm run build

FROM caddy:2-alpine
ENV CHATGO_PORT=8080
COPY Caddyfile /etc/caddy/Caddyfile
COPY docker-entrypoint.sh /usr/local/bin/chatgo-entrypoint
COPY --from=build /app/dist/ /srv/
EXPOSE 8080
ENTRYPOINT ["/bin/sh", "/usr/local/bin/chatgo-entrypoint"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
