#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [ $# -lt 1 ]; then
  echo "用法: $0 data/backups/creditradar-YYYYMMDDHHMMSS.db"
  echo "上传文件包会按同名前缀自动查找 uploads-YYYYMMDDHHMMSS.tgz"
  exit 1
fi

DB_FILE="$1"
if [ ! -f "$DB_FILE" ]; then
  echo "找不到备份文件: $DB_FILE"
  exit 1
fi

STAMP="$(basename "$DB_FILE" .db)"
UPLOADS_FILE="$(dirname "$DB_FILE")/uploads-${STAMP#creditradar-}.tgz"

echo "停止应用..."
docker compose stop app

echo "恢复数据库..."
cp "$DB_FILE" data/creditradar.db

if [ -f "$UPLOADS_FILE" ]; then
  echo "恢复上传文件..."
  rm -rf data/uploads
  tar -xzf "$UPLOADS_FILE" -C data
fi

echo "启动应用..."
docker compose start app
echo "恢复完成。"
