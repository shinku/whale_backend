#!/usr/bin/env bash

set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
CHECK_ONLY=0
WITH_DEPS=0

usage() {
  cat <<'EOF'
用法:
  scripts/update-playwright.sh [选项]

选项:
  --check-only   只检查 Playwright 是否为最新版本，不执行更新
  --with-deps    同时安装 Chromium 所需的 Debian 系统依赖（apt-get）
  -h, --help     显示帮助

环境变量:
  PLAYWRIGHT_BROWSERS_PATH  浏览器缓存目录，默认使用系统缓存目录
  PLAYWRIGHT_NPM_REGISTRY   npm registry 地址，默认读取 npm 配置
  PLAYWRIGHT_CONFIG_PATH    线上配置文件路径，默认: /config/config.json

示例:
  scripts/update-playwright.sh
  scripts/update-playwright.sh --check-only
  scripts/update-playwright.sh --with-deps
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

CONFIG_FILE="${PLAYWRIGHT_CONFIG_PATH:-/config/config.json}"
SYSTEM_BROWSERS_PATH="$(
  node -e "
    const os = require('os');
    const path = require('path');
    const cacheRoot =
      process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
    process.stdout.write(path.join(cacheRoot, 'ms-playwright'));
  "
)"

BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$SYSTEM_BROWSERS_PATH}"
if [[ "$BROWSERS_PATH" != "0" && "$BROWSERS_PATH" != /* ]]; then
  BROWSERS_PATH="$PROJECT_DIR/$BROWSERS_PATH"
fi
export PLAYWRIGHT_BROWSERS_PATH="$BROWSERS_PATH"

CURRENT_VERSION="$(
  node -e "
    try {
      process.stdout.write(require('playwright/package.json').version);
    } catch (_) {}
  " 2>/dev/null || true
)"

REGISTRY="${PLAYWRIGHT_NPM_REGISTRY:-}"
if [[ -z "$REGISTRY" ]] && command -v npm >/dev/null 2>&1; then
  REGISTRY="$(npm config get registry 2>/dev/null || true)"
fi
REGISTRY="${REGISTRY:-https://registry.npmjs.org/}"

LATEST_VERSION="$(
  node -e '
    const registry = process.argv[1].replace(/\/+$/, "");
    fetch(`${registry}/playwright/latest`)
      .then(response => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return response.json();
      })
      .then(data => {
        if (typeof data.version !== "string" || !data.version) {
          throw new Error("missing version");
        }
        process.stdout.write(data.version);
      })
      .catch(error => {
        console.error(error.message);
        process.exit(1);
      });
  ' "$REGISTRY" 2>/dev/null || true
)"

if [[ ! "$LATEST_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+([.-][0-9A-Za-z.-]+)?$ ]]; then
  echo "无法获取 npm 上 Playwright 的最新版本，请检查网络或 npm registry 配置" >&2
  exit 1
fi

echo "项目 Playwright: ${CURRENT_VERSION:-未安装}"
echo "npm 最新版本:   $LATEST_VERSION"
echo "浏览器目录:     $PLAYWRIGHT_BROWSERS_PATH"

NEEDS_UPDATE=0
if [[ "$CURRENT_VERSION" != "$LATEST_VERSION" ]]; then
  NEEDS_UPDATE=1
fi

if (( CHECK_ONLY )); then
  if (( NEEDS_UPDATE )); then
    echo "结果: 需要更新 Playwright（${CURRENT_VERSION:-未安装} -> ${LATEST_VERSION}）"
    exit 1
  fi
  echo "结果: Playwright 已是最新版本"
  exit 0
fi

if (( NEEDS_UPDATE )); then
  echo "正在更新 Playwright 到 ${LATEST_VERSION}..."
  if [[ -f "$PROJECT_DIR/pnpm-lock.yaml" ]]; then
    if command -v pnpm >/dev/null 2>&1; then
      pnpm add "playwright@$LATEST_VERSION"
    elif command -v corepack >/dev/null 2>&1; then
      corepack pnpm add "playwright@$LATEST_VERSION"
    else
      echo "项目使用 pnpm-lock.yaml，但未找到 pnpm 或 corepack" >&2
      exit 1
    fi
  else
    if ! command -v npm >/dev/null 2>&1; then
      echo "未找到 npm，无法更新 Playwright" >&2
      exit 1
    fi
    npm install "playwright@$LATEST_VERSION" --save
  fi
else
  echo "Playwright 包已是最新版本，继续检查浏览器"
fi

PLAYWRIGHT_BIN="$PROJECT_DIR/node_modules/.bin/playwright"
if [[ ! -x "$PLAYWRIGHT_BIN" ]]; then
  echo "未找到可执行的 Playwright CLI: $PLAYWRIGHT_BIN" >&2
  exit 1
fi

INSTALLED_VERSION="$(
  node -e "
    process.stdout.write(require('playwright/package.json').version);
  "
)"

is_required_headless_shell_installed() {
  node - "$PLAYWRIGHT_BROWSERS_PATH" <<'NODE'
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
  process.exit(1);
}

const executable = path.join(
  browsersPath,
  `chromium_headless_shell-${revision}`,
  platformDir,
  'chrome-headless-shell'
);

process.exit(fs.existsSync(executable) ? 0 : 1);
NODE
}

NEEDS_BROWSER_INSTALL=0
if (( NEEDS_UPDATE )); then
  NEEDS_BROWSER_INSTALL=1
elif [[ "$PLAYWRIGHT_BROWSERS_PATH" == "0" ]] ||
  ! is_required_headless_shell_installed; then
  NEEDS_BROWSER_INSTALL=1
fi

if (( NEEDS_BROWSER_INSTALL )); then
  if (( WITH_DEPS )); then
    echo "正在检查并安装 Debian 系统依赖..."
    if [[ "$(id -u)" -eq 0 ]]; then
      "$PLAYWRIGHT_BIN" install-deps chromium
    elif command -v sudo >/dev/null 2>&1; then
      sudo env \
        PATH="$PATH" \
        PLAYWRIGHT_BROWSERS_PATH="$PLAYWRIGHT_BROWSERS_PATH" \
        "$PLAYWRIGHT_BIN" install-deps chromium
    else
      echo "--with-deps 需要 root 权限或 sudo" >&2
      exit 1
    fi
  fi

  echo "正在安装 Playwright $INSTALLED_VERSION 对应的 Chromium headless shell..."
  "$PLAYWRIGHT_BIN" install --only-shell chromium
else
  echo "Chromium headless shell 已安装且与 Playwright $INSTALLED_VERSION 匹配，跳过安装"
fi

if [[ -f "$CONFIG_FILE" ]]; then
  echo "正在更新配置文件: $CONFIG_FILE"
  node - "$CONFIG_FILE" "$PLAYWRIGHT_BROWSERS_PATH" <<'NODE'
const fs = require('fs');

const [configFile, browsersPath] = process.argv.slice(2);

try {
  const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  const currentPlaywright =
    config.playwright &&
    typeof config.playwright === 'object' &&
    !Array.isArray(config.playwright)
      ? config.playwright
      : {};

  if (currentPlaywright.browsersPath === browsersPath) {
    console.log('配置中的 browsersPath 已一致，无需修改');
    process.exit(0);
  }

  config.playwright = {
    ...currentPlaywright,
    browsersPath,
  };

  fs.writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
} catch (error) {
  console.error(`更新配置文件失败: ${error.message}`);
  process.exit(1);
}
NODE
else
  echo "配置文件不存在，跳过写入: $CONFIG_FILE" >&2
fi

echo "完成: Playwright $INSTALLED_VERSION，浏览器目录 $PLAYWRIGHT_BROWSERS_PATH"
