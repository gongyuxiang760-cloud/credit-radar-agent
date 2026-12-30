#!/usr/bin/env bash
# CreditRadar 命令行演示：登录、查看看板、提醒、AI 问答、话术。
set -euo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:8787}"
EMAIL="${EMAIL:-manager1@demo.local}"
PASSWORD="${PASSWORD:-demo1234}"
ACCESS_CODE="${ACCESS_CODE:-}"
JAR="${JAR:-/tmp/creditradar-cli-cookies.txt}"
LOGIN_JSON="/tmp/creditradar-cli-login.json"

die() { echo "错误：$*" >&2; exit 1; }
need_jq() { command -v jq >/dev/null || die "需要 jq，请先安装：brew install jq"; }

login() {
  need_jq
  local payload code
  payload=$(jq -n --arg email "$EMAIL" --arg password "$PASSWORD" --arg code "$ACCESS_CODE" \
    '{email:$email,password:$password} + (if $code == "" then {} else {accessCode:$code} end)')
  code=$(curl -sS --max-time 25 -o "$LOGIN_JSON" -w '%{http_code}' \
    -c "$JAR" -H 'Content-Type: application/json' -d "$payload" \
    "$BASE_URL/api/auth/login" || true)
  if [ "$code" != "200" ]; then
    echo "登录失败（HTTP $code）：" >&2
    cat "$LOGIN_JSON" >&2 || true
    exit 1
  fi
  echo "登录成功：$(jq -r '.user.name + " / " + .user.role + " / " + (.user.team_name // "")' "$LOGIN_JSON")"
  echo "Cookie 已保存：$JAR"
}

ensure_login() {
  if [ ! -s "$JAR" ]; then login; fi
}

whoami() {
  ensure_login
  curl -sS --max-time 15 -b "$JAR" "$BASE_URL/api/auth/me" | jq '{user: (.user | {name,email,role,title,team_name}), scope}'
}

health() {
  curl -sS --max-time 10 "$BASE_URL/api/health" | jq .
}

dashboard() {
  ensure_login
  curl -sS --max-time 20 -b "$JAR" "$BASE_URL/api/dashboard" | jq '{
    today, scope,
    kpi,
    funnel: [.funnel[] | {label, count, amount}],
    due_reminders: [.reminders[:6][] | {tier, company_name, lender, amount, maturity_date, days_left}]
  }'
}

reports() {
  ensure_login
  curl -sS --max-time 20 -b "$JAR" "$BASE_URL/api/reports" | jq '[.items[] | {
    id, company_name, loan_count, total_balance, nearest_maturity, status
  }]'
}

reminders() {
  ensure_login
  curl -sS --max-time 20 -b "$JAR" "$BASE_URL/api/reminders" | jq '{
    counts,
    items: [.items[:8][] | {tier, company_name, lender, amount, maturity_date, days_left, status}]
  }'
}

chat() {
  ensure_login
  local message="${*:-帮我排一下当前客户组合的优先级，并说明理由}"
  curl -sS --max-time 90 -b "$JAR" -H 'Content-Type: application/json' \
    -d "$(jq -n --arg m "$message" '{message:$m}')" \
    "$BASE_URL/api/chat" \
    | jq -r '"intent: " + (.meta.intent // "-") + "   model: " + (.model // "-") + "\n\n" + (.text // "")'
}

scripts() {
  ensure_login
  local id="${1:-1}"
  curl -sS --max-time 90 -b "$JAR" -X POST "$BASE_URL/api/opportunities/$id/scripts?force=1" | jq -r '
    "source: " + (.source // "-") + "   model: " + (.model // "-") + "\n\n" +
    ([.scripts[] | "【" + .scene + " / " + .channel + "】" + .title + "\n" + .body] | join("\n\n"))
  '
}

upload() {
  ensure_login
  local file="${1:-}"
  [ -n "$file" ] || die "用法：$0 upload <pdf路径>"
  [ -f "$file" ] || die "文件不存在：$file"
  curl -sS --max-time 120 -b "$JAR" -F "file=@$file" "$BASE_URL/api/reports/upload" \
    | jq '{ok, reportId, extracted, message: (.message.text // "")}'
}

tour() {
  echo "============================================================"
  echo " CreditRadar 命令行演示  $BASE_URL"
  echo "============================================================"
  echo; echo "## 0. 健康检查"; health
  echo; echo "## 1. 登录"; login
  echo; echo "## 2. 我是谁"; whoami
  echo; echo "## 3. 团队看板"; dashboard
  echo; echo "## 4. 征信库"; reports
  echo; echo "## 5. 提醒中心"; reminders
  echo; echo "## 6. AI 自由问答"; chat "帮我排一下当前客户组合的优先级，并说明理由"
  echo; echo "## 7. AI 生成话术"; scripts 1
  echo; echo "============================================================"
  echo " 完成。打开网页：$BASE_URL"
}

open_ui() {
  node "$(dirname "$0")/cli-open.mjs"
}

case "${1:-help}" in
  login) login ;;
  whoami) whoami ;;
  health) health ;;
  dashboard|dash) dashboard ;;
  reports) reports ;;
  reminders) reminders ;;
  chat) shift; chat "$@" ;;
  scripts) shift; scripts "${1:-1}" ;;
  upload) shift; upload "${1:-}" ;;
  tour) tour ;;
  open) open_ui ;;
  *)
    cat <<USAGE
CreditRadar 命令行演示

用法：
  ./scripts/cli-demo.sh login               # 登录并保存 Cookie
  ./scripts/cli-demo.sh whoami              # 当前用户与数据范围
  ./scripts/cli-demo.sh health              # 服务与模型状态
  ./scripts/cli-demo.sh dashboard           # 团队看板
  ./scripts/cli-demo.sh reports             # 征信库
  ./scripts/cli-demo.sh reminders           # 提醒中心
  ./scripts/cli-demo.sh chat "问题"          # AI 自由问答
  ./scripts/cli-demo.sh scripts 1           # 为机会 1 生成 6 条话术
  ./scripts/cli-demo.sh upload 文件.pdf      # 上传征信
  ./scripts/cli-demo.sh tour                # 一次跑完整条链路
  ./scripts/cli-demo.sh open                # 打开浏览器并自动登录

环境变量：
  BASE_URL=http://127.0.0.1:8787
  EMAIL=manager1@demo.local
  PASSWORD=demo1234
  ACCESS_CODE=                             # 公网体验模式填访问码
USAGE
    ;;
esac
