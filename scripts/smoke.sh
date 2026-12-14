#!/bin/sh
# Run against disposable containers only. Never inherit developer S3 or GitHub keys.
set -eu
STAGING_PASSWORD=$(openssl rand -hex 32)
export STAGING_PASSWORD
run_smoke() (
  container=$(docker run -d --rm --read-only --cap-drop ALL \
    --tmpfs /tmp --tmpfs /app/.data:uid=1000,gid=1000 \
    -p 127.0.0.1:8080:8080 -p 127.0.0.1:8081:8081 \
    -e GRIDCMS_MODE="$1" -e STAGING_PASSWORD -e PUBLIC_URL=http://localhost:8080 \
    -e GITHUB_CLIENT_ID=test-id -e GITHUB_CLIENT_SECRET=test-only \
    -e GITHUB_ORG=example -e GITHUB_TEAM=editors \
    -e SITE_URL=http://localhost:8081 gridcms:local)
  trap 'docker stop "$container" >/dev/null || true' EXIT
  for attempt in $(seq 1 40); do
    if curl -fs http://127.0.0.1:8080/readyz >/dev/null; then
      node "$2"
      exit 0
    fi
    sleep 1
  done
  docker logs "$container"
  exit 1
)
run_smoke mock scripts/smoke.mjs
run_smoke github scripts/smoke-github.mjs
