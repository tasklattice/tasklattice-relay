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

# Verify exact expected bundled plugin count (5 manifests)
manifest_count="$(find /app/dist/extensions -maxdepth 2 -name 'openclaw.plugin.json' | wc -l | tr -d ' ')"
if [ "$manifest_count" != "5" ]; then
  echo "Unexpected OpenClaw bundled plugin count after purification: ${manifest_count} (expected 5)" >&2
  find /app/dist/extensions -maxdepth 2 -name 'openclaw.plugin.json' | sort >&2
  exit 1
fi
