#!/usr/bin/env bash
set -euo pipefail

# Export PayMesh 2026 benchmark services (paymesh-edge, paymesh-ledger, paymesh-partner-hub)
# into standalone Git repositories outside the workspace so they can be pushed to GitHub
# and onboarded individually in AntFlow via Repositories -> Git Repository.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORKSPACE_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
WORKSPACE_REAL="$(python3 -c 'import os, sys; print(os.path.realpath(sys.argv[1]))' "$WORKSPACE_ROOT")"

OUT_DIR="${1:-/tmp/paymesh-2026-repos}"
OUT_REAL="$(python3 -c 'import os, sys; print(os.path.realpath(sys.argv[1]))' "$OUT_DIR")"

if [[ "$OUT_REAL" == "/" || "$OUT_REAL" == "$WORKSPACE_REAL" || "$OUT_REAL" == "$WORKSPACE_REAL"/* || "$WORKSPACE_REAL" == "$OUT_REAL"/* ]]; then
  echo "ERROR: Output directory '$OUT_REAL' must NOT be '/' or overlap workspace root '$WORKSPACE_REAL'." >&2
  exit 1
fi

GIT_SAFE_ARGS=(
  -c core.fsmonitor=false
  -c core.hooksPath=/dev/null
  -c submodule.recurse=false
  -c commit.gpgSign=false
)

GITHUB_OWNER_VAL="${GITHUB_OWNER:-}"
if [[ -n "$GITHUB_OWNER_VAL" && ! "$GITHUB_OWNER_VAL" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]]; then
  echo "ERROR: Invalid GITHUB_OWNER '$GITHUB_OWNER_VAL'." >&2
  exit 1
fi

SERVICES=(
  "paymesh-edge"
  "paymesh-ledger"
  "paymesh-partner-hub"
)

mkdir -p "$OUT_REAL"

for svc in "${SERVICES[@]}"; do
  SRC_DIR="$WORKSPACE_REAL/backend/fixtures/targets/$svc"
  DEST_DIR="$OUT_REAL/$svc"

  if [[ ! -d "$SRC_DIR" ]]; then
    echo "ERROR: Missing source fixture '$SRC_DIR'." >&2
    exit 1
  fi

  rm -rf "$DEST_DIR"
  mkdir -p "$DEST_DIR"

  tar \
    --exclude='.git' \
    --exclude='node_modules' \
    --exclude='dist' \
    --exclude='__pycache__' \
    --exclude='.pytest_cache' \
    --exclude='.venv' \
    --exclude='venv' \
    --exclude='*.pyc' \
    --exclude='*.pyo' \
    --exclude='.env' \
    --exclude='.env.local' \
    --exclude='.env.*.local' \
    --exclude='*.pem' \
    --exclude='*.key' \
    --exclude='id_rsa*' \
    -cf - -C "$SRC_DIR" . | tar -xf - -C "$DEST_DIR"

  if [[ -n "$GITHUB_OWNER_VAL" && -f "$DEST_DIR/antflow.target.json" ]]; then
    python3 - "$DEST_DIR/antflow.target.json" "$GITHUB_OWNER_VAL" "$svc" <<'PY'
import json
import sys
from pathlib import Path

manifest_path = Path(sys.argv[1])
owner = sys.argv[2]
svc = sys.argv[3]

data = json.loads(manifest_path.read_text(encoding="utf-8"))
data["repoRef"] = f"https://github.com/{owner}/{svc}.git"
data["githubRepo"] = f"{owner}/{svc}"
manifest_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
PY
  fi

  git "${GIT_SAFE_ARGS[@]}" -C "$DEST_DIR" init -b main >/dev/null
  if ! git "${GIT_SAFE_ARGS[@]}" -C "$DEST_DIR" config user.name >/dev/null 2>&1; then
    git "${GIT_SAFE_ARGS[@]}" -C "$DEST_DIR" config user.name "AntFlow Benchmark"
  fi
  if ! git "${GIT_SAFE_ARGS[@]}" -C "$DEST_DIR" config user.email >/dev/null 2>&1; then
    git "${GIT_SAFE_ARGS[@]}" -C "$DEST_DIR" config user.email "benchmark@antflow.local"
  fi

  git "${GIT_SAFE_ARGS[@]}" -C "$DEST_DIR" add -A
  git "${GIT_SAFE_ARGS[@]}" -C "$DEST_DIR" commit -q -m "chore: initial standalone $svc benchmark repo"
  echo "Exported $svc -> $DEST_DIR ($(git "${GIT_SAFE_ARGS[@]}" -C "$DEST_DIR" rev-parse --short HEAD))"
done

OWNER_PRINT="${GITHUB_OWNER_VAL:-<your-github-owner>}"

echo ""
echo "Next steps: create 3 empty GitHub repositories ($OWNER_PRINT/paymesh-edge, paymesh-ledger, paymesh-partner-hub)"
echo "and push each standalone repo:"
echo ""
for svc in "${SERVICES[@]}"; do
  echo "  cd \"$OUT_REAL/$svc\""
  echo "  git remote add origin \"https://github.com/$OWNER_PRINT/$svc.git\""
  echo "  git push -u origin main"
  echo ""
done
