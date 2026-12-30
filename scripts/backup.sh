#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if docker compose ps app >/dev/null 2>&1; then
  docker compose exec -T app node scripts/backup.js
else
  node scripts/backup.js
fi
