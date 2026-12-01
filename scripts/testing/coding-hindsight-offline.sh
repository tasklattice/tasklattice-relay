#!/usr/bin/env bash
set -euo pipefail
# The RC's Pi adapter loads the same local MCP server as the installed package;
# native v0 installers and runtime plugin downloads are no longer used.
repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
for platform in ${TALI_RUNTIME_SMOKE_PLATFORMS:-hermes openclaw pi codex claude}; do
  case "$platform" in hermes|openclaw|pi|codex|claude) ;; *) echo "Unsupported platform: $platform" >&2; exit 2 ;; esac
  image="${TALI_RUNTIME_SMOKE_IMAGE:-ghcr.io/tasklattice/tali-agent-${platform}:dev}"
  modes="native durable"
  if [[ "$platform" == "openclaw" ]]; then modes="$modes a2a"; fi
  for mode in $modes; do
    docker run --rm --network none --add-host bridge.fixture.svc.cluster.local:127.0.0.1 --entrypoint /opt/fabric/bin/python \
      --mount "type=bind,source=$repository_root/scripts/testing/fabric-runtime-smoke.py,target=/tmp/fabric-runtime-smoke.py,readonly" \
      "$image" /tmp/fabric-runtime-smoke.py "$platform" "$mode"
  done
done
