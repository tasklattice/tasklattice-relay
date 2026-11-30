#!/usr/bin/env bash
set -euo pipefail

# Build one of the Agent implementations supported by the NemoClaw runtime.
# The selected NemoClaw release tag supplies every supported Agent integration.
readonly AGENT_PLATFORM="${NEMOCLAW_AGENT_PLATFORM:-hermes}"
readonly BUILD_OUTPUT="${NEMOCLAW_BUILD_OUTPUT:-local}"
readonly REPOSITORY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly NEMOCLAW_VERSION="${NEMOCLAW_VERSION:-v0.1.0-rc.7}"

case "$AGENT_PLATFORM" in
  hermes)
    readonly NEMOCLAW_IMAGE="${NEMOCLAW_HERMES_IMAGE:-ghcr.io/tasklattice/tali-nemoclaw-hermes-sandbox:dev}"
    readonly FABRIC_ADAPTER=hermes
    readonly FABRIC_EXTRA=hermes-agent
    readonly FABRIC_STAGE=hermes
    ;;
  pi)
    readonly NEMOCLAW_IMAGE="${NEMOCLAW_PI_IMAGE:-ghcr.io/tasklattice/tali-nemoclaw-pi-sandbox:dev}"
    readonly FABRIC_ADAPTER=""
    readonly FABRIC_EXTRA=""
    readonly FABRIC_STAGE=pi
    ;;
  codex)
    readonly NEMOCLAW_IMAGE="${NEMOCLAW_CODEX_IMAGE:-ghcr.io/tasklattice/tali-nemoclaw-codex-sandbox:dev}"
    readonly FABRIC_ADAPTER=codex
    readonly FABRIC_EXTRA=codex
    readonly FABRIC_STAGE=codex
    ;;
  claude)
    readonly NEMOCLAW_IMAGE="${NEMOCLAW_CLAUDE_IMAGE:-ghcr.io/tasklattice/tali-nemoclaw-claude-sandbox:dev}"
    readonly FABRIC_ADAPTER=claude
    readonly FABRIC_EXTRA=claude
    readonly FABRIC_STAGE=generic
    ;;
  openclaw)
    readonly NEMOCLAW_IMAGE="${NEMOCLAW_OPENCLAW_IMAGE:-ghcr.io/tasklattice/tali-nemoclaw-openclaw-sandbox:dev}"
    readonly FABRIC_ADAPTER=openclaw
    readonly FABRIC_EXTRA=openclaw
    readonly FABRIC_STAGE=openclaw
    ;;
  *) echo "Unsupported NEMOCLAW_AGENT_PLATFORM: $AGENT_PLATFORM" >&2; exit 2 ;;
esac
readonly DEFAULT_UPSTREAM_IMAGE="tali-nemoclaw-${AGENT_PLATFORM}-upstream:${NEMOCLAW_VERSION#v}"
readonly WRAPPER_DOCKERFILE="$REPOSITORY_ROOT/infra/docker/Dockerfile.nemoclaw-${AGENT_PLATFORM}"

case "$BUILD_OUTPUT" in
  local)
    if [[ "$NEMOCLAW_IMAGE" != *:dev ]]; then
      echo "Local Sandbox builds must use a :dev final image tag: $NEMOCLAW_IMAGE" >&2
      exit 2
    fi
    readonly UPSTREAM_IMAGE="${NEMOCLAW_UPSTREAM_IMAGE:-$DEFAULT_UPSTREAM_IMAGE}"
    ;;
  ci-push)
    if [[ "${CI:-}" != "true" || "${GITHUB_ACTIONS:-}" != "true" ]]; then
      echo "Release image builds are only supported by the GitHub Actions release workflow." >&2
      exit 2
    fi
    if [[ "${GITHUB_REF_TYPE:-}" != "tag" || ! "${GITHUB_REF_NAME:-}" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
      echo "Release image builds require a semantic version tag in GitHub Actions." >&2
      exit 2
    fi
    case "${GITHUB_WORKFLOW_REF:-}" in
      */.github/workflows/release.yml@refs/tags/"${GITHUB_REF_NAME}") ;;
      */.github/workflows/release-control-plane.yml@refs/tags/"${GITHUB_REF_NAME}")
        if [[ ! "$GITHUB_REF_NAME" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)-rc\.([1-9][0-9]*)$ ]]; then
          echo "Incremental RC image builds require a canonical vMAJOR.MINOR.PATCH-rc.N tag." >&2
          exit 2
        fi
        ;;
      *)
        echo "Release image builds require an approved tag release workflow." >&2
        exit 2
        ;;
    esac
    if [ -z "${NEMOCLAW_UPSTREAM_IMAGE:-}" ]; then
      echo "NEMOCLAW_UPSTREAM_IMAGE is required when NEMOCLAW_BUILD_OUTPUT=ci-push." >&2
      exit 2
    fi
    if [ -z "${DOCKER_DEFAULT_PLATFORM:-}" ]; then
      echo "DOCKER_DEFAULT_PLATFORM is required when NEMOCLAW_BUILD_OUTPUT=ci-push." >&2
      exit 2
    fi
    release_version="${GITHUB_REF_NAME#v}"
    release_architecture="${DOCKER_DEFAULT_PLATFORM#linux/}"
    if [[ "$NEMOCLAW_IMAGE" != *:"${release_version}-${release_architecture}" ]]; then
      echo "CI release image tag does not match the workflow version and architecture: $NEMOCLAW_IMAGE" >&2
      exit 2
    fi
    readonly UPSTREAM_IMAGE="$NEMOCLAW_UPSTREAM_IMAGE"
    ;;
  *)
    echo "Unsupported NEMOCLAW_BUILD_OUTPUT: $BUILD_OUTPUT" >&2
    exit 2
    ;;
esac

build_image() {
  if [ "$BUILD_OUTPUT" = "ci-push" ]; then
    docker buildx build \
      --platform "$DOCKER_DEFAULT_PLATFORM" \
      --push \
      "$@"
  else
    docker build "$@"
  fi
}

build_context="$(mktemp -d "${TMPDIR:-/tmp}/tali-nemoclaw.XXXXXX")"
trap 'rm -rf "$build_context"' EXIT

node "$REPOSITORY_ROOT/scripts/prepare-nemoclaw-source.mjs" "$build_context" "$NEMOCLAW_VERSION"
node "$REPOSITORY_ROOT/scripts/prepare-nemoclaw-image-sources.mjs" "$build_context"

# Export the catalog from the installed adapter, then label exactly that image.
# The RC Dockerfile verifies CATALOG against its installed runtime before publishing.
upstream_args=(
  --file "$build_context/image/fabric/Dockerfile"
  --build-context "sources=$build_context/.build/image-sources/fabric"
  --build-arg "HARNESS=$AGENT_PLATFORM"
  --build-arg "ADAPTER=$FABRIC_ADAPTER"
  --build-arg "EXTRA=$FABRIC_EXTRA"
  --build-arg "ADAPTER_ID=nvidia.fabric.$AGENT_PLATFORM"
  --build-arg "STAGE=$FABRIC_STAGE"
)
if [ "$BUILD_OUTPUT" = "ci-push" ]; then
  docker buildx build --platform "$DOCKER_DEFAULT_PLATFORM" \
    "${upstream_args[@]}" --target catalog --output "type=local,dest=$build_context/.tali-catalog" "$build_context"
else
  docker build "${upstream_args[@]}" --target catalog --output "type=local,dest=$build_context/.tali-catalog" "$build_context"
fi
catalog="$(cat "$build_context/.tali-catalog/catalog.json")"
build_image "${upstream_args[@]}" --target labeled --build-arg "CATALOG=$catalog" --tag "$UPSTREAM_IMAGE" "$build_context"
build_image --file "$WRAPPER_DOCKERFILE" --build-arg "BASE_IMAGE=$UPSTREAM_IMAGE" \
  --build-context "sources=$build_context/.build/image-sources/fabric" --tag "$NEMOCLAW_IMAGE" "$REPOSITORY_ROOT"
