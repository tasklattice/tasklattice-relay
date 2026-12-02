#!/usr/bin/env bash
# Purify Hermes bundled skills, MCP/plugin catalogs, and built-in SaaS/IM plugins
# for air-gapped enterprise use. Relay delivers MCP servers, Skills, A2A, Memory,
# Vector DB, and Telemetry centrally from the Control Plane.
set -euo pipefail

# 1. Clear bundled skills, optional skills, external MCP catalog (66), and external plugin catalog (975)
rm -rf \
  /opt/hermes/skills/* \
  /opt/hermes/optional-skills/* \
  /opt/hermes/optional-mcps/* \
  /opt/hermes/plugin-catalog/*.yaml

# 2. Prune bundled plugins under /opt/hermes/plugins while preserving all Python
#    framework modules (__init__.py, _common.py, _shared.py, plugin_loader.py, etc.).
readonly PLUGINS_ROOT="/opt/hermes/plugins"

# Remove unwanted standalone top-level bundled plugins
rm -rf \
  "${PLUGINS_ROOT}/disk-cleanup" \
  "${PLUGINS_ROOT}/google_meet" \
  "${PLUGINS_ROOT}/hermes-achievements" \
  "${PLUGINS_ROOT}/security-guidance" \
  "${PLUGINS_ROOT}/teams_pipeline"

# Remove all leaf plugin subdirs inside pure external/SaaS/channel categories,
# keeping category-level .py helper modules intact for core imports.
prune_all_subdirs() {
  local dir="$1"
  [ -d "$dir" ] || return 0
  local entry
  for entry in "$dir"/*; do
    [ -d "$entry" ] || continue
    [ "$(basename "$entry")" = "__pycache__" ] && continue
    rm -rf "$entry"
  done
}

prune_all_subdirs "${PLUGINS_ROOT}/platforms"
prune_all_subdirs "${PLUGINS_ROOT}/browser"
prune_all_subdirs "${PLUGINS_ROOT}/web"
prune_all_subdirs "${PLUGINS_ROOT}/image_gen"
prune_all_subdirs "${PLUGINS_ROOT}/video_gen"
prune_all_subdirs "${PLUGINS_ROOT}/cron_providers"
prune_all_subdirs "${PLUGINS_ROOT}/computer_use"
prune_all_subdirs "${PLUGINS_ROOT}/memory"

# Keep only required subdirs in core categories
keep_only_subdir() {
  local dir="$1"
  local keep="$2"
  [ -d "$dir" ] || return 0
  local entry name
  for entry in "$dir"/*; do
    [ -d "$entry" ] || continue
    name="$(basename "$entry")"
    if [ "$name" != "$keep" ] && [ "$name" != "__pycache__" ]; then
      rm -rf "$entry"
    fi
  done
}

keep_only_subdir "${PLUGINS_ROOT}/config_backends" "tali"
keep_only_subdir "${PLUGINS_ROOT}/model-providers" "custom"
keep_only_subdir "${PLUGINS_ROOT}/delegation" "default"
keep_only_subdir "${PLUGINS_ROOT}/dashboard_auth" "session_token"

# Sanity-check remaining bundled plugin manifests
echo "Remaining Hermes bundled plugin manifests:"
find "${PLUGINS_ROOT}" -name 'plugin.yaml' | sort
