#!/usr/bin/env bash
# Purify OpenClaw bundled skills & extensions for air-gapped enterprise use.
# Relay delivers MCP servers and Skills centrally from the Control Plane.
set -euo pipefail

# Remove default MCP helper skill
rm -rf /app/skills/mcporter

# Bundled extensions allowlist:
#   - openai:           Required by Relay's models.providers.openai (LiteLLM)
#   - memory-core:      Required for OpenClaw Native Memory mode
#   - browser:          Local / remote CDP browser engine (no public SaaS)
#   - document-extract: Local document text/image extraction
#   - web-readability:  Local HTML article extractor
#   - image-generation-core: Internal helper directory (not a plugin)
# Note: Relay injects `fabric-shared-config` and `tali-a2a` externally at runtime.
prune_extensions_dir() {
  local root="$1"
  [ -d "$root" ] || return 0
  local entry name
  for entry in "$root"/*; do
    [ -d "$entry" ] || continue
    name="$(basename "$entry")"
    case "$name" in
      openai|memory-core|browser|document-extract|web-readability|image-generation-core)
        ;;
      *)
        rm -rf "$entry"
        ;;
    esac
  done
}

prune_extensions_dir /app/extensions
prune_extensions_dir /app/dist/extensions

# Verify all required core extensions remain present (resilient to upstream adding/removing
# unrelated non-manifest helper folders during Backports) and no unexpected plugins leaked.
required_extensions=(openai memory-core browser document-extract web-readability)
for ext in "${required_extensions[@]}"; do
  if [ ! -f "/app/dist/extensions/${ext}/openclaw.plugin.json" ]; then
    echo "Required OpenClaw extension manifest missing after purification: ${ext}" >&2
    find /app/dist/extensions -maxdepth 2 -name 'openclaw.plugin.json' | sort >&2
    exit 1
  fi
done
echo "Verified required OpenClaw extensions after purification:"
find /app/dist/extensions -maxdepth 2 -name 'openclaw.plugin.json' | sort
