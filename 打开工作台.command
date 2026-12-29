#!/bin/bash
cd "$(dirname "$0")" || exit 1
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null;then
  echo '请先从 https://nodejs.org 安装 Node.js 24 或更新的长期支持版。'
  read -r -p '按回车退出'
  exit 1
fi
node tools/launch.mjs "$@" || { echo '启动失败，请看 README 的常见问题。'; read -r -p '按回车退出'; exit 1; }
