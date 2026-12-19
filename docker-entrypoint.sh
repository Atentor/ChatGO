#!/bin/sh
set -eu

: "${RESTGO_URL:?Defina RESTGO_URL com o endereço HTTP ou HTTPS do RestGo}"
export RESTGO_URL="${RESTGO_URL%/}"

exec "$@"
