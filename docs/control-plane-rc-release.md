# Complete, incremental RC releases

The historical workflow path `.github/workflows/release-control-plane.yml` now
publishes a **complete Relay RC**, not a Control-only patch. Its display name is
`Release incremental RC`. Stable releases still use `release.yml`, which excludes
RC tags.

```sh
git tag v0.2.8-rc.1
git push origin v0.2.8-rc.1
# After fixes:
git tag v0.2.8-rc.2
git push origin v0.2.8-rc.2
```

## No stable-release dependency

RC1 builds all seven first-party images for amd64 and arm64:

- tali-control (Control, Worker, runtime bridge, embedded OpenShell runner)
- tali-project-agent-runtime (executes published Project Agent versions)
- tali-builtin-agent
- tali-agent-hermes
- tali-agent-codex
- tali-agent-claude
- tali-agent-openclaw

The LiteLLM gateway is not part of the RC: the chart keeps its pinned
`tali-litellm:1.106.4-guard.1` from tasklattice-litellm-guard.

Every image and the Relay Chart uses the current RC version, for example
`0.2.8-rc.1`. Neither `0.2.7` nor a not-yet-published stable `0.2.8` is required.
Third-party dependencies retain the upstream versions declared in the source.
Control embeds the freshly packaged Relay and patched OpenShell Worker charts.

## Explicit release stages

```text
plan → validate
  ├─ build-core-platforms    → publish-core-manifests
  └─ build-sandbox-platforms → publish-sandbox-manifests
                                  ↓ (both groups successful)
                             publish-chart
                                  ↓
                             github-release
```

- **Plan** resolves the previous RC, image changes and four separate matrices.
- **Validate** runs tests and packages the two Chart inputs once.
- **Architecture builds** use separate Core and Sandbox jobs; names include the
  image/Agent and CPU architecture. These jobs push architecture-specific tags.
- **Manifest jobs** run once per image (five Core, three Sandbox). Each either
  merges architecture manifests or copies the previous digest, then uploads a
  receipt tied to this tag and commit. The job name shows `build` or `reuse`.
- **Chart publication** requires successful manifest jobs in both groups and
  checks all seven receipts before pushing the Chart and saving release assets.
- **GitHub Release** only consumes verified assets after Chart publication; it
  has no registry write permission.

If a whole group is reuse-only, skip its architecture build matrix but still run
its manifest jobs. A failed/cancelled build or validation is not treated as that
legitimate skip. Manifest stages may complete independently, as in the stable
release workflow; Chart/Release publication cannot proceed after either fails.
The shared `.github/actions/publish-rc-image` composite only deduplicates the
per-image setup/publish steps; it does not merge the visible Core/Sandbox stages.

## Subsequent RCs

The planner queries all published GitHub prereleases and selects the highest
lower RC number in the same series. A failed workflow without a completed GitHub
Release is not a predecessor. The previous `release-manifest.json` records source
commit, all seven image digests, and build/reuse provenance. Its source SHA must
match its tag and be an ancestor of the new commit.

If no predecessor, no compatible manifest, or divergent history exists, perform
a full build. A malformed manifest/tag mismatch fails closed. Missing per-image
metadata causes that image to be rebuilt. An unavailable reuse digest stops the
release rather than silently using a different image.

The planner compares Git paths (including deletions and both sides of renames):

| Changed source | Rebuilt images |
|---|---|
| Control, charts, docs or skill artifacts | Control |
| Runner | Control + Runner |
| Expert Runtime | Control + Expert Runtime + tali-builtin-agent |
| Built-in Agent / MCP | Control + tali-builtin-agent |
| Contracts, lockfiles, Dockerfiles, workflows, scripts, unknown paths | All seven |

Control is always rebuilt because its embedded Chart has the new RC version.
The rules intentionally prefer extra rebuilds over missing a shared dependency.
First-party library dependencies may still be compiled inside an image build;
this does not imply building/publishing another image.

Unchanged images are copied by **manifest digest**, not by a mutable prior tag,
and get the new RC tag. Their content digests must remain identical. Both CPU
architectures and attached attestations remain in the copied multiarch manifest.
BuildKit cache can accelerate rebuilt core images; correctness does not depend on
cache hits. Sandbox builds use the existing full-release builder scripts.

The Actions summary shows the plan. The downloadable `release-manifest.json`
records what was built versus reused, source RC/digest, new reference and digest.
The GitHub prerelease is created only after all images and the Chart are published.
Control's two architecture jobs consume exactly the same prepared Chart files.
Each manifest job emits an independent `rc-image-receipt-<key>` artifact. Missing,
duplicate, foreign-tag/commit or invalid-digest receipts block final publication.
Validation runs the full workspace tests/typechecks and Helm/OCP checks even when
only a subset of images needs rebuilding.

## Upgrade

```sh
helm upgrade --install tali-relay \
  oci://ghcr.io/tasklattice/charts/tali-relay \
  --version 0.2.8-rc.2 -n tali --create-namespace -f your-values.yaml
```

Remove stale `images.*.tag` overrides to use the new Chart's version policy. Avoid
blindly using `--reuse-values`, which can preserve old tags. Preserve environment
settings such as `openshift.enabled`; the Chart generates component configuration
from those settings. Select prereleases explicitly with `--version`.

No stable or `latest` tag is changed by this workflow. The existing stable release
workflow still performs full builds; automatically promoting a validated RC's
same digests to a stable release is not implemented by this RC workflow change.

## Permissions and retries

GitHub Actions needs GHCR package access. Build/publish jobs have package write
permission; only publication has GitHub Release write permission. Actions are
pinned to commit SHAs. RC parsing and Chart packaging remain tag-workflow guarded.

Already published final image/chart versions or GitHub Releases are rejected.
Publishing across GHCR and GitHub is not transactional: a failure may leave some
images or the Chart published. Use a new RC tag after partial publication instead
of silently replacing released content. Failed architecture tags alone can be
rebuilt. This code change does not create, move or push any release tags.
