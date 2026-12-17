#!/usr/bin/env bash
set -euo pipefail

# Standalone SPIRE installer for local/dev clusters, mirroring
# scripts/deploy-agent-sandbox-local.sh.
#
# When the target cluster already provides SPIRE (for example managed by
# platform SRE / GitOps), skip this script and deploy Relay with:
#   SPIFFE_MODE=external SPIRE_NAMESPACE=<ns> SPIFFE_TRUST_DOMAIN=<domain>

kube_context="${KUBE_CONTEXT:-}"
spire_namespace="${SPIRE_NAMESPACE:-spire-system}"
spire_release="${SPIRE_RELEASE:-spire}"
spire_crds_release="${SPIRE_CRDS_RELEASE:-spire-crds}"
trust_domain="${SPIFFE_TRUST_DOMAIN:-relay.local}"
cluster_name="${SPIFFE_CLUSTER_NAME:-orbstack}"
storage_class="${SPIRE_STORAGE_CLASS:-local-path}"
spire_crds_version="${SPIRE_CRDS_VERSION:-0.6.1}"
spire_chart_version="${SPIRE_CHART_VERSION:-0.31.1}"
helm_timeout="${SPIRE_HELM_TIMEOUT:-180s}"

for command_name in helm kubectl jq; do
  command -v "$command_name" >/dev/null || { echo "Required command: $command_name" >&2; exit 1; }
done
if [[ -z "$kube_context" ]]; then
  kube_context="$(kubectl config current-context)"
fi

# Refuse to install a competing second SPIRE server when another namespace or
# release already runs SPIRE in this cluster.
existing_spire="$(kubectl --context "$kube_context" get statefulsets,deployments -A -o json | jq -r \
  --arg ns "$spire_namespace" --arg rel "$spire_release" '
    def server: test("(^|-)spi(re|ffe)-server($|-)");
    [.items[] | select((.metadata.name | server) or
      any(.spec.template.spec.containers[];
        (.name | server) or (.image | split("/") | last | split("@")[0] | split(":")[0] | server))) |
      select(.metadata.namespace != $ns or
        (.metadata.annotations["meta.helm.sh/release-name"] // "") != $rel) |
      "\(.metadata.namespace)/\(.metadata.name)"] | join(", ")
  ')"
if [[ -n "$existing_spire" ]]; then
  echo "Another SPIRE server already exists ($existing_spire). Reuse it with SPIFFE_MODE=external SPIRE_NAMESPACE=<namespace> (or leave SPIFFE_MODE=auto to reuse it automatically)." >&2
  exit 1
fi

if ! helm repo list -o json 2>/dev/null | jq -e 'any(.[]; .name == "spiffe")' >/dev/null 2>&1; then
  helm repo add spiffe https://spiffe.github.io/helm-charts-hardened/ >/dev/null
fi

helm --kube-context "$kube_context" upgrade --install "$spire_crds_release" spiffe/spire-crds \
  --version "$spire_crds_version" \
  --namespace "$spire_namespace" \
  --create-namespace \
  --wait \
  --timeout "$helm_timeout"

helm --kube-context "$kube_context" upgrade --install "$spire_release" spiffe/spire \
  --version "$spire_chart_version" \
  --namespace "$spire_namespace" \
  --set "global.spire.clusterName=$cluster_name" \
  --set "global.spire.trustDomain=$trust_domain" \
  --set "spire-server.persistence.storageClass=$storage_class" \
  --set "spire-server.persistence.size=1Gi" \
  --set "spiffe-csi-driver.enabled=true" \
  --set "spiffe-oidc-discovery-provider.enabled=false" \
  --wait \
  --timeout "$helm_timeout"

kubectl --context "$kube_context" get csidriver csi.spiffe.io >/dev/null
echo "SPIRE ($trust_domain) is ready in namespace $spire_namespace."
