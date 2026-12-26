#!/usr/bin/env bash

set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
DEFAULT_BROWSERS_PATH="/config/.playwright-browsers"
BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$DEFAULT_BROWSERS_PATH}"
CONFIG_FILE="${PLAYWRIGHT_CONFIG_PATH:-/config/config.json}"
CHECK_ONLY=0
WITH_DEPS=0
FORCE=0

usage() {
  cat <<'EOF'
用法:
  scripts/install-playwright-production.sh [选项]

说明:
  按当前项目安装的 Playwright 版本，将 Chromium headless shell 安装到
  /config/.playwright-browsers。不会升级 package.json 或依赖。

选项:
  --check-only   只检查当前版本对应的浏览器是否已安装
  --with-deps    同时安装 Chromium 所需的 Debian 系统依赖（需要 root 或 sudo）
  --force        即使浏览器已存在，也重新执行安装
  -h, --help     显示帮助

环境变量:
  PLAYWRIGHT_BROWSERS_PATH  覆盖浏览器目录，默认: /config/.playwright-browsers
  PLAYWRIGHT_CONFIG_PATH    配置文件路径，默认: /config/config.json

示例:
  scripts/install-playwright-production.sh
  scripts/install-playwright-production.sh --check-only
  scripts/install-playwright-production.sh --with-deps
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --check-only)
      CHECK_ONLY=1
      ;;
    --with-deps)
      WITH_DEPS=1
      ;;
    --force)
      FORCE=1
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "未知参数: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "此脚本仅支持 Linux（Debian）环境，当前系统: $(uname -s)" >&2
  exit 1
fi

if (( WITH_DEPS )) && ! command -v apt-get >/dev/null 2>&1; then
  echo "--with-deps 需要 Debian/Ubuntu 的 apt-get" >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "缺少命令: node" >&2
  exit 1
fi

cd "$PROJECT_DIR"

BROWSERS_PATH="${BROWSERS_PATH%/}"
if [[ "$BROWSERS_PATH" != /* ]]; then
  BROWSERS_PATH="$PROJECT_DIR/$BROWSERS_PATH"
fi
export PLAYWRIGHT_BROWSERS_PATH="$BROWSERS_PATH"

if [[ -f "$CONFIG_FILE" ]]; then
  CONFIG_BROWSERS_PATH="$(
    node - "$CONFIG_FILE" <<'NODE'
const fs = require('fs');

const configFile = process.argv[2];
const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
const value = config?.playwright?.browsersPath;
process.stdout.write(typeof value === 'string' ? value.trim().replace(/\/+$/, '') : '');
NODE
  )"

  if [[ -n "$CONFIG_BROWSERS_PATH" && "$CONFIG_BROWSERS_PATH" != "$BROWSERS_PATH" ]]; then
    if [[ -n "${PLAYWRIGHT_BROWSERS_PATH:-}" ]]; then
      echo "提示: 环境变量路径与 $CONFIG_FILE 中的 browsersPath 不一致，本次使用环境变量路径" >&2
    else
      echo "配置路径不一致:" >&2
      echo "  $CONFIG_FILE: $CONFIG_BROWSERS_PATH" >&2
      echo "  脚本默认路径: $BROWSERS_PATH" >&2
      echo "请修改配置或通过 PLAYWRIGHT_BROWSERS_PATH 指定相同目录" >&2
      exit 1
    fi
  fi
fi

PLAYWRIGHT_BIN="$PROJECT_DIR/node_modules/.bin/playwright"
if [[ ! -x "$PLAYWRIGHT_BIN" ]]; then
  echo "未找到 Playwright CLI: $PLAYWRIGHT_BIN" >&2
  echo "请先在当前项目安装依赖" >&2
  exit 1
fi

PLAYWRIGHT_VERSION="$(
  node -e "
    process.stdout.write(require('playwright/package.json').version);
  "
)"

EXPECTED_EXECUTABLE="$(
  node - "$BROWSERS_PATH" <<'NODE'
const fs = require('fs');
const path = require('path');

const browsersPath = process.argv[2];
const playwrightPackage = require.resolve('playwright/package.json');
const corePackage = require.resolve('playwright-core/package.json', {
  paths: [path.dirname(playwrightPackage)],
});
const metadata = JSON.parse(
  fs.readFileSync(path.join(path.dirname(corePackage), 'browsers.json'), 'utf8')
);
const revision = metadata.browsers?.find(
  browser => browser.name === 'chromium-headless-shell'
)?.revision;

const platformDir =
  process.arch === 'arm64'
    ? 'chrome-headless-shell-linux-arm64'
    : process.arch === 'x64'
    ? 'chrome-headless-shell-linux64'
    : '';

if (!revision || !platformDir) {
  console.error('当前系统架构不受此脚本支持');
  process.exit(1);
}

process.stdout.write(
  path.join(
    browsersPath,
    `chromium_headless_shell-${revision}`,
    platformDir,
    'chrome-headless-shell'
  )
);
NODE
)"

echo "Playwright 版本: $PLAYWRIGHT_VERSION"
echo "浏览器目录:     $BROWSERS_PATH"
echo "目标程序:       $EXPECTED_EXECUTABLE"

if [[ -x "$EXPECTED_EXECUTABLE" ]]; then
  echo "当前 Playwright 版本对应的 Chromium headless shell 已安装"
  if (( CHECK_ONLY || ! FORCE )); then
    exit 0
  fi
  echo "已指定 --force，继续重新安装"
elif (( CHECK_ONLY )); then
  echo "当前 Playwright 版本对应的 Chromium headless shell 尚未安装" >&2
  exit 1
fi

if ! mkdir -p "$BROWSERS_PATH" 2>/dev/null; then
  echo "无法创建浏览器目录: $BROWSERS_PATH" >&2
  echo "请使用有写权限的用户执行，或调整目录权限" >&2
  exit 1
fi

if [[ ! -w "$BROWSERS_PATH" ]]; then
  echo "浏览器目录不可写: $BROWSERS_PATH" >&2
  exit 1
fi

if (( WITH_DEPS )); then
  echo "正在检查并安装 Debian 系统依赖..."
  if [[ "$(id -u)" -eq 0 ]]; then
    "$PLAYWRIGHT_BIN" install-deps chromium
  elif command -v sudo >/dev/null 2>&1; then
    sudo env PATH="$PATH" "$PLAYWRIGHT_BIN" install-deps chromium
  else
    echo "--with-deps 需要 root 权限或 sudo" >&2
    exit 1
  fi
fi

echo "正在安装 Playwright $PLAYWRIGHT_VERSION 对应的 Chromium headless shell..."
"$PLAYWRIGHT_BIN" install --only-shell chromium

if [[ ! -x "$EXPECTED_EXECUTABLE" ]]; then
  echo "安装完成后仍未找到目标程序: $EXPECTED_EXECUTABLE" >&2
  exit 1
fi

echo "安装完成"
echo "浏览器目录: $BROWSERS_PATH"
if [[ "$(id -u)" -eq 0 ]]; then
  echo "当前以 root 安装；如果 PM2 使用其他用户，请确保该用户可读执行："
  echo "  chmod -R a+rX \"$BROWSERS_PATH\""
fi
