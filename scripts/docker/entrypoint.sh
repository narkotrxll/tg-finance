#!/bin/sh
# Makes the mounted data directory writable, then drops root privileges.
set -e

mkdir -p /app/data

if [ "$(id -u)" = "0" ]; then
  chown -R node:node /app/data
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi

exec "$@"
