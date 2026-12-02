#!/usr/bin/env bash
# Pinned multi-arch static CLI binaries shared across all TaskLattice Relay Agent images.
# Intended to run in a dedicated BuildKit builder stage (`AS cli-tools`) so all 4 harnesses share cache.
set -euo pipefail

readonly YQ_VERSION="v4.45.4"
readonly KUBECTL_VERSION="v1.32.3"
readonly HELM_VERSION="v3.17.3"
readonly KUSTOMIZE_VERSION="v5.6.0"
readonly DUCKDB_VERSION="v1.2.2"

readonly OUT_DIR="/opt/tali-cli/bin"
mkdir -p "$OUT_DIR"

arch="$(dpkg --print-architecture)"
case "$arch" in
  amd64)
    duckdb_arch="amd64"
    ;;
  arm64)
    duckdb_arch="aarch64"
    ;;
  *)
    echo "Unsupported architecture for Relay CLI toolkit: $arch" >&2
    exit 1
    ;;
esac

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends ca-certificates curl tar unzip
rm -rf /var/lib/apt/lists/*

workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

# 1. yq (Mike Farah Go v4 — YAML/JSON/TOML/XML)
curl -fsSL "https://github.com/mikefarah/yq/releases/download/${YQ_VERSION}/yq_linux_${arch}" \
  -o "${OUT_DIR}/yq"
chmod 0755 "${OUT_DIR}/yq"

# 2. kubectl
curl -fsSL "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/${arch}/kubectl" \
  -o "${OUT_DIR}/kubectl"
chmod 0755 "${OUT_DIR}/kubectl"

# 3. helm
curl -fsSL "https://get.helm.sh/helm-${HELM_VERSION}-linux-${arch}.tar.gz" \
  -o "${workdir}/helm.tar.gz"
tar -xzf "${workdir}/helm.tar.gz" -C "${workdir}" "linux-${arch}/helm"
install -m 0755 "${workdir}/linux-${arch}/helm" "${OUT_DIR}/helm"

# 4. kustomize
curl -fsSL "https://github.com/kubernetes-sigs/kustomize/releases/download/kustomize%2F${KUSTOMIZE_VERSION}/kustomize_${KUSTOMIZE_VERSION}_linux_${arch}.tar.gz" \
  -o "${workdir}/kustomize.tar.gz"
tar -xzf "${workdir}/kustomize.tar.gz" -C "${workdir}" kustomize
install -m 0755 "${workdir}/kustomize" "${OUT_DIR}/kustomize"

# 5. duckdb (single-binary SQL analytics CLI for Parquet/CSV/JSON/SQLite/PostgreSQL)
curl -fsSL "https://github.com/duckdb/duckdb/releases/download/${DUCKDB_VERSION}/duckdb_cli-linux-${duckdb_arch}.zip" \
  -o "${workdir}/duckdb.zip"
unzip -q -o "${workdir}/duckdb.zip" duckdb -d "${workdir}"
install -m 0755 "${workdir}/duckdb" "${OUT_DIR}/duckdb"

# Sanity check every binary for the target architecture
"${OUT_DIR}/yq" --version
"${OUT_DIR}/kubectl" version --client
"${OUT_DIR}/helm" version --short
"${OUT_DIR}/kustomize" version
"${OUT_DIR}/duckdb" --version
