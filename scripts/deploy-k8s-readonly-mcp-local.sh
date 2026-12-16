#!/usr/bin/env bash
# Deploy a strictly read-only Kubernetes & Disk Diagnostics Streamable-HTTP MCP
# server in the `tali` namespace for local OrbStack SRE Codex Agent triage.
#
# Security guarantees:
# - Dedicated ServiceAccount `sre-readonly-inspector` bound to a ClusterRole
#   with ONLY `get` and `list` verbs (NO delete/create/update/patch/exec,
#   NO secrets access).
# - Runs the canonical `tali-builtin-agent` image in `k8s-readonly-mcp` mode
#   where every MCP tool is strictly read-only (`readOnlyHint: true`,
#   `destructiveHint: false`).
set -euo pipefail

KUBECTL_CONTEXT="${KUBECTL_CONTEXT:-orbstack}"
NAMESPACE="${TALI_NAMESPACE:-tali}"
BUILTIN_AGENT_IMAGE="${TALI_BUILTIN_AGENT_IMAGE:-ghcr.io/tasklattice/tali-builtin-agent:dev}"
if [[ "$NAMESPACE" != tali ]]; then
  echo "The local inspector is scoped to the tali namespace." >&2
  exit 1
fi

# Only the MCP Pod and the Relay gateway need this token. Never put it in
# a ConfigMap, CLI arguments, or the Agent's prompt.
kube=(kubectl --context "$KUBECTL_CONTEXT" -n "$NAMESPACE")
auth_secret="$("${kube[@]}" get secret k8s-readonly-mcp-auth --ignore-not-found -o name)"
if [[ -z "$auth_secret" ]]; then
  openssl rand -hex 32 | tr -d '\n' | "${kube[@]}" create secret generic k8s-readonly-mcp-auth \
    --from-file=token=/dev/stdin --dry-run=client -o json |
    kubectl label --local -f - app.kubernetes.io/instance=tali-relay -o json |
    "${kube[@]}" create -f -
fi

manifest="$(cat <<'EOF'
apiVersion: v1
kind: ServiceAccount
metadata:
  name: sre-readonly-inspector
  namespace: tali
  labels:
    app.kubernetes.io/instance: tali-relay
    app.kubernetes.io/name: k8s-readonly-mcp
    app.kubernetes.io/part-of: tali-relay
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: tali-sre-readonly-inspector
  annotations:
    meta.helm.sh/release-namespace: tali
    meta.helm.sh/release-name: tali-relay
  labels:
    app.kubernetes.io/name: k8s-readonly-mcp
    app.kubernetes.io/part-of: tali-relay
rules:
  - apiGroups: [""]
    resources:
      - nodes
      - pods
      - events
      - persistentvolumes
      - persistentvolumeclaims
      - namespaces
    verbs: ["list"]
  - apiGroups: [""]
    resources: ["pods", "pods/log"]
    verbs: ["get"]
  - apiGroups: ["apps"]
    resources:
      - deployments
      - statefulsets
      - daemonsets
    verbs: ["list"]
  - apiGroups: ["batch"]
    resources:
      - jobs
    verbs: ["list"]
  - apiGroups: ["storage.k8s.io"]
    resources:
      - storageclasses
      - volumeattachments
    verbs: ["list"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata:
  name: tali-sre-readonly-inspector
  annotations:
    meta.helm.sh/release-namespace: tali
    meta.helm.sh/release-name: tali-relay
  labels:
    app.kubernetes.io/name: k8s-readonly-mcp
    app.kubernetes.io/part-of: tali-relay
subjects:
  - kind: ServiceAccount
    name: sre-readonly-inspector
    namespace: tali
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: ClusterRole
  name: tali-sre-readonly-inspector
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: k8s-readonly-mcp
  namespace: tali
  labels:
    app.kubernetes.io/instance: tali-relay
    app.kubernetes.io/name: k8s-readonly-mcp
    app.kubernetes.io/part-of: tali-relay
spec:
  replicas: 1
  selector:
    matchLabels:
      app.kubernetes.io/name: k8s-readonly-mcp
  template:
    metadata:
      labels:
        app.kubernetes.io/name: k8s-readonly-mcp
        app.kubernetes.io/part-of: tali-relay
    spec:
      serviceAccountName: sre-readonly-inspector
      automountServiceAccountToken: true
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        runAsGroup: 1000
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: mcp
          image: __BUILTIN_AGENT_IMAGE__
          imagePullPolicy: IfNotPresent
          args: ["k8s-readonly-mcp"]
          env:
            - name: MCP_TOKEN
              valueFrom:
                secretKeyRef:
                  name: k8s-readonly-mcp-auth
                  key: token
            - name: PORT
              value: "8080"
          ports:
            - name: http
              containerPort: 8080
          readinessProbe:
            httpGet:
              path: /healthz
              port: http
            initialDelaySeconds: 2
            periodSeconds: 5
          livenessProbe:
            httpGet:
              path: /healthz
              port: http
            initialDelaySeconds: 5
            periodSeconds: 15
          resources:
            requests:
              cpu: 25m
              memory: 64Mi
            limits:
              cpu: 200m
              memory: 256Mi
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
---
apiVersion: v1
kind: Service
metadata:
  name: k8s-readonly-mcp
  namespace: tali
  labels:
    app.kubernetes.io/instance: tali-relay
    app.kubernetes.io/name: k8s-readonly-mcp
    app.kubernetes.io/part-of: tali-relay
spec:
  selector:
    app.kubernetes.io/name: k8s-readonly-mcp
  ports:
    - name: http
      port: 8080
      targetPort: http
EOF
)"
printf '%s\n' "${manifest//__BUILTIN_AGENT_IMAGE__/$BUILTIN_AGENT_IMAGE}" | kubectl --context "$KUBECTL_CONTEXT" apply -f -

"${kube[@]}" rollout status deploy/k8s-readonly-mcp --timeout=90s
echo "=== RBAC Read-Only Verification ==="
verify_inspector_permission() {
  local expected="$1" actual
  shift
  actual="$(kubectl --context "$KUBECTL_CONTEXT" auth can-i "$@" \
    --as="system:serviceaccount:${NAMESPACE}:sre-readonly-inspector" -A || true)"
  printf "  can-i %-35s => %s\n" "$*" "$actual"
  [[ "$actual" == "$expected" ]] || { echo "Unexpected inspector access: $*" >&2; exit 1; }
}
verify_inspector_permission yes get pods
verify_inspector_permission yes list nodes
verify_inspector_permission yes list persistentvolumeclaims
verify_inspector_permission yes get pods --subresource=log
verify_inspector_permission no delete pods
verify_inspector_permission no delete persistentvolumeclaims
verify_inspector_permission no delete nodes
verify_inspector_permission no patch deployments
verify_inspector_permission no create pods --subresource=exec
verify_inspector_permission no get secrets
verify_inspector_permission no list secrets
verify_inspector_permission no get configmaps
