#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
case "${1:-}" in
  ""|--open|--test) ;;
  *) echo 'Usage: bash start.sh [--open|--test]' >&2; exit 2 ;;
esac
if ! test -x .venv-linux/bin/python; then
  if command -v uv >/dev/null; then
    uv venv --python '>=3.11' .venv-linux
  else
    python3 -m venv .venv-linux
  fi
fi
if ! test -e .venv-linux/ready || test requirements.txt -nt .venv-linux/ready; then
  if command -v uv >/dev/null; then
    uv pip install --python .venv-linux/bin/python -r requirements.txt
  else
    .venv-linux/bin/python -m pip install -r requirements.txt
  fi
  touch .venv-linux/ready
fi
if [[ "${1:-}" == --test ]]; then
  exec .venv-linux/bin/python -m unittest discover -s tests -v
fi
if [[ ! -f node_modules/@playwright/mcp/cli.js || ! -f node_modules/three/build/three.cjs ]] && command -v npm >/dev/null; then
  npm ci --ignore-scripts --no-audit --no-fund || echo 'Check npm dependencies for Browser MCP and 3D animation'
fi
exec .venv-linux/bin/python run.py "$@"
