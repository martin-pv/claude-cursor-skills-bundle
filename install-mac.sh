#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="${HOME}/.claude/skills"
CURSOR_DEST="${HOME}/.cursor/skills-cursor"

usage() {
  cat <<USAGE >&2
Copy bundled skills into your personal Claude skills folder (${DEST}).

Also optional: replicate the merge into ~/.cursor/skills-cursor for Cursor IDE.

Usage:
  ./install-mac.sh [--dry-run] [--cursor]

Options:
  --dry-run   Print rsync plan without modifying files.
  --cursor    Also mirror into ${CURSOR_DEST}
  -h, --help  Show this message
USAGE
}

DRY=false
CURSOR_INSTALL=false

for arg in "$@"; do
  case "${arg}" in
    --dry-run) DRY=true ;;
    --cursor) CURSOR_INSTALL=true ;;
    -h|--help) usage; exit 0 ;;
    *)
      printf 'Unknown argument: %s\n' "${arg}" >&2
      usage
      exit 1
      ;;
  esac
done

copy_tree() {
  local label="$1" src="$2" dst="$3"
  if [[ ! -d "${src}" ]]; then
    echo "Missing source folder: ${src}" >&2
    exit 1
  fi
  mkdir -p "${dst}"
  if "${DRY}"; then
    echo "[dry-run] rsync '${src%/}'/ → '${dst}/' (${label})"
    rsync --dry-run -a "${src%/}/" "${dst}/"
  else
    echo "Syncing (${label}) → ${dst}"
    rsync -a "${src%/}/" "${dst}/"
  fi
}

# Cursor tree first so the Claude tree wins on duplicate directory names/files.
copy_tree "cursor-agents (${ROOT}/skills/cursor-agents)" "${ROOT}/skills/cursor-agents" "${DEST}"
copy_tree "claude (${ROOT}/skills/claude)" "${ROOT}/skills/claude" "${DEST}"

if "${CURSOR_INSTALL}"; then
  echo "Installing Cursor IDE skills under ${CURSOR_DEST}"
  copy_tree "cursor-agents → Cursor" "${ROOT}/skills/cursor-agents" "${CURSOR_DEST}"
  copy_tree "claude → Cursor" "${ROOT}/skills/claude" "${CURSOR_DEST}"
fi

if "${DRY}"; then
  echo "[dry-run] finished (no writes)"
else
  echo "Done. Restart Claude Desktop / Claude Code if this was the first time creating ~/.claude/skills."
fi
