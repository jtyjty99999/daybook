#!/bin/zsh
set -e
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
umask 077
mkdir -p bin
if [[ "${1:-}" == "--service" ]]; then
  exec > bin/startup.log 2>&1
  date
fi
# Use an existing compatible Node without loading interactive shell extensions.
candidates=("$(command -v node || true)" /opt/homebrew/bin/node /usr/local/bin/node "$HOME"/.nvm/versions/node/v*/bin/node(NOn))
runtime=""
for candidate in "${candidates[@]}"; do
  if [[ -x "$candidate" ]] && "$candidate" -e 'const [m,n]=process.versions.node.split(".").map(Number);process.exit(m>22||m===22&&n>=13?0:1)'; then
    runtime="$candidate"
    break
  fi
done
if [[ -z "$runtime" ]]; then
  echo '请安装 Node.js 22.13 或更新版本。'
  exit 1
fi
export PATH="${runtime:h}:$PATH"
"$runtime" -p '"Node "+process.version+" · "+process.arch'
if [[ "${1:-}" == "--service" ]]; then
  exec "$runtime" server.mjs --prebuilt
fi
if [[ ! -d node_modules ]]; then npm ci; fi
./mac-build.sh
open ./拾页.app
