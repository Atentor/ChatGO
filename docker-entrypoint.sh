#!/bin/sh
set -eu

: "${RESTGO_URL:?Defina RESTGO_URL com o endereço HTTP ou HTTPS do RestGo}"
export RESTGO_URL="${RESTGO_URL%/}"

if [ "${1:-}" = caddy ] && [ "${2:-}" = run ]; then
	port="${CHATGO_PORT:-8080}"
	(
		until wget -q -T 2 -O /dev/null "http://127.0.0.1:$port/" 2>/dev/null; do
			sleep 1
		done
		printf 'ChatGO online na porta %s.\n' "$port"
	) &
fi

exec "$@"
