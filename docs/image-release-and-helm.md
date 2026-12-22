# Image Release and Helm Deployment

## Image Inventory

TaskLattice Relay publishes **seven first-party images**:

| Image | Build entry point | Purpose | Published architectures |
| --- | --- | --- | --- |
| `tali-control` | `deploy/docker/Dockerfile`, target `control` | Web UI, REST/WebSocket API, Control Worker, and embedded OpenShell runtime | amd64, arm64 |
| `tali-builtin-agent` | `deploy/docker/Dockerfile`, target `tali-builtin-agent` | Multi-mode MCP and managed built-in A2A Agent runtime | amd64, arm64 |
| `tali-agent-hermes` | The same script (`hermes`) + `deploy/docker/agents/Dockerfile.agent` (`--target hermes`) | Dynamic Sandbox for the Hermes Agent | amd64, arm64 |
| `tali-agent-codex` | The same script (`codex`) + `deploy/docker/agents/Dockerfile.agent` (`--target codex`) | Codex Fabric console | amd64, arm64 |
| `tali-agent-claude` | The same script (`claude`) + `deploy/docker/agents/Dockerfile.agent` (`--target claude`) | Claude Code Fabric console | amd64, arm64 |
| `tali-agent-openclaw` | The same script (`openclaw`) + `deploy/docker/agents/Dockerfile.agent` (`--target openclaw`) | OpenClaw Fabric Web UI & TUI | amd64, arm64 |
| `tali-project-agent-runtime` | `deploy/docker/Dockerfile`, target `expert-agent-runtime` | Runs published Project Agent versions as A2A services | amd64, arm64 |

Runtime dependencies include PostgreSQL, LiteLLM, Docling, Hindsight, the Agent
Sandbox controller, and the OpenShell gateway, supervisor and trusted Sandbox
runtime. Optional Keycloak adds its own image. Use the rendered chart image
inventory for a concrete installation; the count depends on enabled resources.

## Build Relationships

`control` and `runner` share the Node 22 dependency and TypeScript compilation
stages. The runner also downloads the selected OpenShell CLI release.

The LiteLLM gateway image `ghcr.io/tasklattice/tali-litellm` is not built by Relay.
It is published by [tasklattice-litellm-guard](https://github.com/tasklattice/tasklattice-litellm-guard),
which owns the TaskLattice Guard Guardrail Provider, under tags
`<litellm-version>-guard.<n>`. The chart pins `images.litellm.tag` (currently
`1.106.4-guard.1`); Relay releases neither rebuild nor re-tag it. To adopt a new Provider
or LiteLLM release, change that pin after the Provider project publishes it.
Local development uses the published pin as the source for the local
`ghcr.io/tasklattice/tali-litellm:dev` tag. The local deployment script reuses the
pinned image from Docker when available, pulls it when missing, and sets the
`:dev` tag before deploying the Helm dev profile.

Both Agent images use the immutable NemoClaw v0.1.0-rc.7/Fabric/OpenShell
cohort in `deploy/nemoclaw-release.json`. Image assets are downloaded and checked
against upstream SHA-256 digests. The official Fabric Dockerfile exports its
catalog first, then embeds the matching catalog in the labeled image. Thin Relay
wrappers add `tali-fabric`, resource plugins and build-time Memory dependencies.
The source cache stays pristine. Runtime startup never installs packages.

Hermes uses the native API and TUI backend managed by Fabric; Pi uses the Fabric SDK and a local Hindsight MCP process.
See [the runtime contract](nemoclaw-v0.1.0-rc.7.md) for supported behavior.

`npm run images:build:dev` builds all seven first-party images from the current
checkout and selected upstream sources, then stores the results only in the
local Docker daemon under `:dev`. It never pulls and retags a published
TaskLattice image. Release builds use Buildx registry output instead: the
selected upstream stage is pushed under an
architecture-specific `build-upstream-<release>-<architecture>` tag in the final
image repository, and the wrapper stage is then pushed directly to its release
tag. This avoids importing two complete Agent images into the hosted runner's
local Docker layer store.

Every Agent build pipeline follows the same layering convention:

```text
selected upstream source tag + selected base image tag
  -> tali-agent-<agent>-upstream:<release> (build-time only)
  -> deploy/docker/agents/Dockerfile.<agent>
  -> ghcr.io/<owner>/tali-agent-<agent>:<release>
```

The selected source tag must resolve to the reviewed commit. Update the release
manifest and review the cohort and asset hashes together when changing upstream
versions. Relay startup and integration code belongs in wrapper layers.

## GitHub Actions Release

`.github/workflows/release.yml` responds only to semantic version tags, for
example:

```bash
git tag v0.3.0
git push origin v0.3.0
```

This tag-triggered GitHub Actions workflow is the only supported entry point for
building or publishing Release images and charts. Local npm commands build
`:dev` images and a development chart only; the release-output paths reject
non-GitHub-Actions, non-release-workflow, and non-semantic-tag environments.

The workflow runs tests, type checking, and Helm rendering before building the
seven GHCR images in parallel. Each image publishes `X.Y.Z`. Stable releases also update `latest`, while
prerelease tags such as `v0.3.0-rc.1` do not. After a successful build, the
workflow:

1. Publishes `oci://ghcr.io/<owner>/charts/tali-relay:X.Y.Z`.
2. Creates a GitHub Release.
3. Attaches the self-contained `tali-X.Y.Z.tgz` package to the Release.
4. Triggers a fresh Kind smoke test that downloads the attached package, pulls
   the `X.Y.Z` images, installs the packaged Chart, and waits for healthy Pods.

Upstream source commits and asset digests are checked on each build. The
OpenShell CLI stage bypasses the build cache and verifies the selected binary
against the release cohort checksum.

GHCR packages must be public unless the target cluster is configured with a
pull secret. After publishing packages from the repository for the first time,
verify in the GitHub package settings that the visibility of all seven image
packages and the chart package matches the deployment environment.

## Deploy from a GitHub Release

The Chart/package and Helm release name is `tali-relay`. The examples deploy it
into the product-level `tali` namespace.

For upgrades to a Chart using `tali-project-agent-runtime`, update any explicit
`images.expertAgentRuntime.repository` override to the new repository or its
mirror before deploying.

```bash
VERSION="<release-version>"
curl -fLO "https://github.com/tasklattice/tasklattice-relay/releases/download/v${VERSION}/tali-relay-${VERSION}.tgz"
helm upgrade --install tali-relay "./tali-relay-${VERSION}.tgz" \
  --namespace tali \
  --create-namespace \
  --wait \
  --timeout 30m
```

The chart can also be installed directly from GHCR OCI:

```bash
VERSION="<release-version>"
helm upgrade --install tali-relay \
  oci://ghcr.io/tasklattice/charts/tali-relay \
  --version "${VERSION}" \
  --namespace tali \
  --create-namespace \
  --wait \
  --timeout 30m
```

The default values publish Control as `ClusterIP`; the development profile
switches it to `LoadBalancer` for the local validation path. Local sign-in uses
`admin/password`, and OpenShell uses plaintext communication inside the cluster
while accepting unauthenticated clients. These defaults allow a trusted local cluster to start directly, but
they are not suitable for a shared or public environment. At a minimum,
production deployments must replace every `secrets.*` value through a private
values file and configure TLS/OIDC for OpenShell and the ingress. If the Agent
Sandbox controller is already installed in the cluster, set
`agentSandbox.enabled=false` to avoid managing the cluster-scoped CRDs and
controller more than once.

Private GHCR images require a pull secret that is passed to both the TaskLattice Relay
Pods and dynamic Sandboxes:

```yaml
global:
  imagePullSecrets:
    - name: ghcr-pull
openshell:
  server:
    sandboxImagePullSecrets:
      - name: ghcr-pull
```
