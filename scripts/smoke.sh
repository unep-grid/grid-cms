#!/bin/sh
# Run against a disposable container only. Never inherit developer S3 keys.
set -eu
STAGING_PASSWORD=$(openssl rand -hex 32)
export STAGING_PASSWORD
container=$(docker run -d --rm --read-only --cap-drop ALL \
  --tmpfs /tmp --tmpfs /app/.data:uid=1000,gid=1000 \
  -p 127.0.0.1:8080:8080 -p 127.0.0.1:8081:8081 \
  -e STAGING_PASSWORD -e PUBLIC_URL=http://localhost:8080 \
  -e SITE_URL=http://localhost:8081 gridcms:local)
trap 'docker stop "$container" >/dev/null || true' EXIT
for attempt in $(seq 1 40); do
  if curl -fs http://127.0.0.1:8080/readyz >/dev/null; then
    node scripts/smoke.mjs
    exit 0
  fi
  sleep 1
done
docker logs "$container"
exit 1
