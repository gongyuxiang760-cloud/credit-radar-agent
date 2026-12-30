#!/usr/bin/env bash
# 本地现场演示：三角色可登录、无访问码、模型已配置。
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${PORT:-8787}"
echo "启动 CreditRadar 本地演示：http://127.0.0.1:${PORT}"
echo "账号：manager1@demo.local / demo1234（主管）  admin@demo.local / demo1234（经营者）"
PUBLIC_DEMO=0 SHOW_DEMO_ACCOUNTS=1 DEMO_ACCESS_CODE= PORT="$PORT" node server/index.js
