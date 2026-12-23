{{- define "tali.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end }}

{{- define "tali.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- $name := include "tali.name" . -}}
{{- if contains $name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}
{{- end }}

{{- define "tali.componentName" -}}
{{- printf "%s-%s" (include "tali.fullname" .root) .component | trunc 63 | trimSuffix "-" -}}
{{- end }}

{{- define "tali.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/part-of: tali
{{- end }}

{{- define "tali.selectorLabels" -}}
app.kubernetes.io/name: {{ include "tali.name" .root }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/component: {{ .component }}
{{- end }}

{{- define "tali.componentLabels" -}}
{{ include "tali.labels" .root }}
app.kubernetes.io/name: {{ include "tali.name" .root }}
app.kubernetes.io/component: {{ .component }}
{{- end }}

{{/* OCP DNS Service port 53 is translated to backend port 5353. */}}
{{- define "tali.dnsEgressRule" -}}
to:
  - namespaceSelector: {}
    {{- if .Values.openshift.enabled }}
    podSelector: {}
    {{- end }}
ports:
  - protocol: UDP
    port: 53
  - protocol: TCP
    port: 53
  {{- if .Values.openshift.enabled }}
  - protocol: UDP
    port: 5353
  - protocol: TCP
    port: 5353
  {{- end }}
{{- end }}

{{- define "tali.argocdSyncWave" -}}
{{- index (dict "prerequisites" "-10" "foundation" "10" "database" "20" "platform" "30" "application" "40" "exposure" "50") .name -}}
{{- end }}

{{- define "tali.resourceAnnotations" -}}
{{- $annotations := deepCopy (default (dict) .annotations) -}}
{{- $_ := set $annotations "argocd.argoproj.io/sync-wave" (include "tali.argocdSyncWave" (dict "root" .root "name" .wave)) -}}
{{- toYaml $annotations -}}
{{- end }}

{{- define "tali.image" -}}
{{- $registry := trimSuffix "/" .root.Values.global.imageRegistry -}}
{{- $repository := .image.repository -}}
{{- if or (not (hasKey .image "useGlobalRegistry")) .image.useGlobalRegistry -}}
{{- printf "%s/%s:%s" $registry $repository (default .root.Chart.AppVersion .image.tag) -}}
{{- else -}}
{{- printf "%s:%s" $repository (default .root.Chart.AppVersion .image.tag) -}}
{{- end -}}
{{- end }}

{{- define "tali.runtimeImagesEnabled" -}}
{{- $settings := default (dict) .Values.openshift.runtimeImages -}}
{{- $enabled := false -}}
{{- if hasKey $settings "enabled" -}}
{{- if not (kindIs "bool" $settings.enabled) -}}
{{- fail "openshift.runtimeImages.enabled must be a boolean" -}}
{{- end -}}
{{- $enabled = $settings.enabled -}}
{{- end -}}
{{- and .Values.openshift.enabled $enabled -}}
{{- end }}

{{/* Resolve every tenant image through the same source. Keep the final repository
     component and its tag/digest; ImageStream repositories cannot contain slashes.
     Control-plane Pod images deliberately continue to use tali.image. */}}
{{- define "tali.runtimeImageReference" -}}
{{- if eq (include "tali.runtimeImagesEnabled" .root) "true" -}}
{{- $host := default "image-registry.openshift-image-registry.svc:5000" .root.Values.openshift.imageRegistryHost -}}
{{- if not (regexMatch "^[a-zA-Z0-9][a-zA-Z0-9.-]*(:[0-9]+)?$" $host) -}}
{{- fail "openshift.imageRegistryHost must be a registry host[:port], without scheme or path" -}}
{{- end -}}
{{- $leaf := last (splitList "/" .reference) -}}
{{- $name := regexFind "^[^:@]+" $leaf -}}
{{- if or (gt (len $name) 253) (not (regexMatch "^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$" $name)) -}}
{{- fail (printf "Invalid ImageStream name in tenant image %s; use a lowercase DNS repository name" .reference) -}}
{{- end -}}
{{- if .repositoryOnly -}}
{{- if ne $leaf $name -}}
{{- fail (printf "Tenant image repository %s must not include a tag or digest; use its tag setting" .reference) -}}
{{- end -}}
{{- else -}}
{{- if not (regexMatch "^[^:@]+(:[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127})?(@[a-zA-Z][a-zA-Z0-9_+.-]*:[a-fA-F0-9]{32,})?$" $leaf) -}}
{{- fail (printf "Invalid tag/digest in tenant image %s" .reference) -}}
{{- end -}}
{{- end -}}
{{- printf "%s/%s/%s" $host (include "tali.imageSourceNamespace" .root) $leaf -}}
{{- else -}}
{{- .reference -}}
{{- end -}}
{{- end }}

{{- define "tali.runtimeImage" -}}
{{- include "tali.runtimeImageReference" (dict "root" .root "reference" (include "tali.image" .)) -}}
{{- end }}

{{- define "tali.secretName" -}}
{{- include "tali.componentName" (dict "root" .root "component" (printf "%s-config" .component)) -}}
{{- end }}

{{- define "tali.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "tali.componentName" (dict "root" . "component" "control")) .Values.serviceAccount.name -}}
{{- else -}}
{{- required "serviceAccount.name is required when serviceAccount.create=false" .Values.serviceAccount.name -}}
{{- end -}}
{{- end }}

{{- define "tali.runtimeServiceAccountName" -}}
{{- if .Values.serviceAccount.runtime.create -}}
{{- default (include "tali.componentName" (dict "root" . "component" "runtime")) .Values.serviceAccount.runtime.name -}}
{{- else -}}
{{- required "serviceAccount.runtime.name is required when serviceAccount.runtime.create=false" .Values.serviceAccount.runtime.name -}}
{{- end -}}
{{- end }}

{{- define "tali.controlWorkerServiceAccountName" -}}
{{- include "tali.componentName" (dict "root" . "component" "control-worker") -}}
{{- end }}

{{- define "tali.credential" -}}__TALI_CREDENTIAL_{{ . }}__{{- end -}}

{{- define "tali.databaseUrl" -}}
{{- include "tali.credential" "databaseUrl" -}}
{{- end }}

{{- define "tali.hindsightServiceName" -}}
{{- include "tali.componentName" (dict "root" . "component" "hindsight-api") -}}
{{- end }}

{{- define "tali.hindsightDatabaseName" -}}
{{- $value := required "hindsight.database.name is required" .Values.hindsight.database.name -}}
{{- if not (regexMatch "^[a-z_][a-z0-9_]{0,62}$" $value) -}}
{{- fail "hindsight.database.name must be a lowercase PostgreSQL identifier" -}}
{{- end -}}
{{- $value -}}
{{- end }}

{{- define "tali.hindsightDatabaseUser" -}}
{{- $value := required "hindsight.database.user is required" .Values.hindsight.database.user -}}
{{- if not (regexMatch "^[a-z_][a-z0-9_]{0,62}$" $value) -}}
{{- fail "hindsight.database.user must be a lowercase PostgreSQL identifier" -}}
{{- end -}}
{{- $value -}}
{{- end }}

{{- define "tali.hindsightDatabaseSchema" -}}
{{- $value := required "hindsight.database.schema is required" .Values.hindsight.database.schema -}}
{{- if not (regexMatch "^[a-z_][a-z0-9_]{0,62}$" $value) -}}
{{- fail "hindsight.database.schema must be a lowercase PostgreSQL identifier" -}}
{{- end -}}
{{- $value -}}
{{- end }}

{{- define "tali.hindsightDatabaseUrl" -}}
{{- include "tali.credential" "hindsightDatabaseUrl" -}}
{{- end }}

{{- define "tali.hindsightUrl" -}}
{{- printf "http://%s.%s.svc.cluster.local:%v" (include "tali.hindsightServiceName" .) .Release.Namespace .Values.hindsight.service.port -}}
{{- end }}

{{- define "tali.hindsightSecretChecksum" -}}
{{- $config := include "tali.hindsightConfig" . -}}
{{- printf "%s:%s:%s" $config (.Files.Get "files/hindsight-entrypoint.py") (.Files.Get "files/hindsight-bootstrap.py") | sha256sum -}}
{{- end }}

{{- define "tali.hindsightSettings" -}}
- name: HOME
  value: /tmp
- name: PYTHONDONTWRITEBYTECODE
  value: "1"
- name: LITELLM_LOCAL_MODEL_COST_MAP
  value: "True"
- name: HINDSIGHT_API_DATABASE_URL
  value: {{ include "tali.hindsightDatabaseUrl" . | quote }}
- name: HINDSIGHT_API_MIGRATION_DATABASE_URL
  value: {{ include "tali.hindsightDatabaseUrl" . | quote }}
- name: HINDSIGHT_API_DATABASE_SCHEMA
  value: {{ include "tali.hindsightDatabaseSchema" . | quote }}
- name: HINDSIGHT_API_RUN_MIGRATIONS_ON_STARTUP
  value: "false"
- name: HINDSIGHT_API_VECTOR_EXTENSION
  value: pgvector
- name: HINDSIGHT_API_TEXT_SEARCH_EXTENSION
  value: native
- name: HINDSIGHT_API_TENANT_EXTENSION
  value: hindsight_api.extensions.builtin.tenant:ApiKeyTenantExtension
- name: HINDSIGHT_API_TENANT_API_KEY
  value: {{ (include "tali.credential" "hindsightApiKey") | quote }}
- name: HINDSIGHT_API_MCP_ENABLED
  value: "false"
- name: HINDSIGHT_API_LLM_TRACE_ENABLED
  value: "false"
- name: HINDSIGHT_API_LLM_DEBUG_DUMP_4XX
  value: "false"
- name: HINDSIGHT_API_METRICS_INCLUDE_BANK_ID
  value: "false"
- name: HINDSIGHT_API_METRICS_BACKLOG_ENABLED
  value: "true"
- name: HINDSIGHT_API_LOG_FORMAT
  value: json
- name: HINDSIGHT_API_LOG_JSON_FIELDS
  value: severity,message,timestamp,logger
- name: HINDSIGHT_API_LLM_PROVIDER
  value: {{ .Values.hindsight.models.llmProvider | quote }}
- name: HINDSIGHT_API_LLM_BASE_URL
  value: {{ printf "http://127.0.0.1:%v/v1" .Values.hindsight.router.port | quote }}
- name: HINDSIGHT_API_LLM_MODEL
  value: {{ .Values.hindsight.models.llm | quote }}
- name: HINDSIGHT_API_LLM_API_KEY
  value: {{ (include "tali.credential" "hindsightRouterToken") | quote }}
- name: HINDSIGHT_API_LLM_SEND_BANK_AS_USER
  value: "true"
- name: HINDSIGHT_API_EMBEDDINGS_PROVIDER
  value: {{ .Values.hindsight.models.embeddingProvider | quote }}
{{- if eq .Values.hindsight.models.embeddingProvider "openai" }}
- name: HINDSIGHT_API_EMBEDDINGS_OPENAI_BASE_URL
  value: {{ printf "http://127.0.0.1:%v/v1" .Values.hindsight.router.port | quote }}
- name: HINDSIGHT_API_EMBEDDINGS_OPENAI_MODEL
  value: {{ .Values.hindsight.models.embedding | quote }}
- name: HINDSIGHT_API_EMBEDDINGS_OPENAI_API_KEY
  value: {{ (include "tali.credential" "hindsightRouterToken") | quote }}
- name: HINDSIGHT_API_EMBEDDINGS_OPENAI_DIMENSIONS
  value: {{ .Values.hindsight.models.embeddingDimensions | quote }}
{{- else if eq .Values.hindsight.models.embeddingProvider "litellm" }}
- name: HINDSIGHT_API_EMBEDDINGS_LITELLM_API_BASE
  value: {{ printf "http://127.0.0.1:%v" .Values.hindsight.router.port | quote }}
- name: HINDSIGHT_API_EMBEDDINGS_LITELLM_MODEL
  value: {{ .Values.hindsight.models.embedding | quote }}
- name: HINDSIGHT_API_EMBEDDINGS_LITELLM_API_KEY
  value: {{ (include "tali.credential" "hindsightRouterToken") | quote }}
{{- end }}
- name: HINDSIGHT_API_RERANKER_PROVIDER
  value: {{ .Values.hindsight.models.rerankerProvider | quote }}
{{- if eq .Values.hindsight.models.rerankerProvider "litellm" }}
- name: HINDSIGHT_API_RERANKER_LITELLM_API_BASE
  value: {{ printf "http://127.0.0.1:%v" .Values.hindsight.router.port | quote }}
- name: HINDSIGHT_API_RERANKER_LITELLM_MODEL
  value: {{ .Values.hindsight.models.reranker | quote }}
- name: HINDSIGHT_API_RERANKER_LITELLM_API_KEY
  value: {{ (include "tali.credential" "hindsightRouterToken") | quote }}
- name: HINDSIGHT_API_RERANKER_SEND_BANK_AS_HEADER
  value: "true"
{{- end }}
{{- end }}

{{- define "tali.hindsightConfig" -}}
{{- $common := dict -}}
{{- range (include "tali.hindsightSettings" . | fromYamlArray) -}}
{{- $_ := set $common .name .value -}}
{{- end -}}
{{- $api := dict "HINDSIGHT_API_PORT" (.Values.hindsight.service.port | toString) "HINDSIGHT_API_WORKER_ENABLED" (not .Values.hindsight.worker.enabled | toString) -}}
{{- $worker := dict "HINDSIGHT_API_WORKER_HTTP_PORT" (.Values.hindsight.worker.service.port | toString) "HINDSIGHT_API_DB_MAX_PARALLEL_WORKERS_PER_GATHER" "0" -}}
{{- $router := dict "host" "0.0.0.0" "port" .Values.hindsight.router.port "controlBaseUrl" (printf "http://%s.%s.svc.cluster.local:%v" (include "tali.componentName" (dict "root" . "component" "control")) .Release.Namespace .Values.control.service.port) "controlToken" (include "tali.credential" "hindsightRouterToken") "routerToken" (include "tali.credential" "hindsightRouterToken") "embeddingDimensions" .Values.hindsight.models.embeddingDimensions -}}
{{- dict "common" $common "api" $api "worker" $worker "router" $router "migration" (dict "schema" (include "tali.hindsightDatabaseSchema" .) "embeddingDimensions" .Values.hindsight.models.embeddingDimensions) | toPrettyJson -}}
{{- end }}

{{- define "tali.hindsightRouterContainer" -}}
- name: project-router
  image: {{ include "tali.image" (dict "root" .root "image" .root.Values.images.control) }}
  imagePullPolicy: {{ .root.Values.images.control.pullPolicy }}
  command: ["node", "apps/control/.output/hindsight-router/hindsight-router.mjs"]
  env:
    - name: TALI_HINDSIGHT_CONFIG
      value: /etc/hindsight/config.json
    - name: TALI_HINDSIGHT_LOCAL_HEALTH_URL
      value: {{ printf "http://127.0.0.1:%v/health" .hindsightPort | quote }}
  volumeMounts:
    - name: hindsight-config
      mountPath: /etc/hindsight
      readOnly: true
  ports:
    - name: project-router
      containerPort: {{ .root.Values.hindsight.router.port }}
      protocol: TCP
  readinessProbe:
    httpGet:
      path: /health
      port: project-router
    initialDelaySeconds: 1
    periodSeconds: 5
  livenessProbe:
    httpGet:
      path: /health/live
      port: project-router
    initialDelaySeconds: 5
    periodSeconds: 10
  resources:
    {{- toYaml .root.Values.hindsight.router.resources | nindent 4 }}
  securityContext:
    allowPrivilegeEscalation: false
    readOnlyRootFilesystem: true
    capabilities:
      drop: ["ALL"]
{{- end }}

{{/* Encode structured values as TOML inline tables, preserving types and escaping. */}}
{{- define "tali.tomlValue" -}}
{{- if kindIs "map" . -}}
{ {{- $parts := list -}}{{- range $key, $value := . -}}
{{- $parts = append $parts (printf "%s = %s" ($key | toJson) (include "tali.tomlValue" $value)) -}}
{{- end -}}{{ join ", " $parts }} }
{{- else if kindIs "slice" . -}}
[{{- $parts := list -}}{{- range . -}}{{- $parts = append $parts (include "tali.tomlValue" .) -}}{{- end -}}{{ join ", " $parts }}]
{{- else -}}{{ toJson . }}{{- end -}}
{{- end }}

{{- define "tali.controlPlaneMcpEnabled" -}}
{{- $cfg := .Values.controlPlaneMcp | default dict -}}
{{- if hasKey $cfg "enabled" -}}
{{- $cfg.enabled -}}
{{- else -}}
true
{{- end -}}
{{- end }}

{{- define "tali.controlPlaneMcpPort" -}}
{{- $cfg := .Values.controlPlaneMcp | default dict -}}
{{- $svc := $cfg.service | default dict -}}
{{- default 8080 $svc.port -}}
{{- end }}

{{- define "tali.selfHostedK8sReadonlyClusterRoleName" -}}
{{- $name := include "tali.componentName" (dict "root" . "component" "self-hosted-k8s-ro") -}}
{{- $scopeId := printf "%s/%s" .Release.Namespace $name -}}
{{- printf "%s-%s" ($name | trunc 48 | trimSuffix "-") ($scopeId | sha256sum | trunc 12) -}}
{{- end }}

{{- define "tali.selfHostedArgoWorkflowsReadonlyClusterRoleName" -}}
{{- $name := include "tali.componentName" (dict "root" . "component" "self-hosted-argowf-ro") -}}
{{- $scopeId := printf "%s/%s" .Release.Namespace $name -}}
{{- printf "%s-%s" ($name | trunc 48 | trimSuffix "-") ($scopeId | sha256sum | trunc 12) -}}
{{- end }}

{{- define "tali.controlConfig" -}}
{{- if not .Values.control.publicUrls -}}
{{- fail "control.publicUrls must contain at least one allowed origin" -}}
{{- end -}}
{{- if not (kindIs "slice" .Values.control.publicUrls) -}}
{{- fail "control.publicUrls must be an array of HTTP(S) origins" -}}
{{- end -}}
{{- range .Values.control.publicUrls -}}
{{- if not (kindIs "string" .) -}}
{{- fail "control.publicUrls entries must be HTTP(S) origins" -}}
{{- end -}}
{{- if not (regexMatch "^https?://[^/?#@*[:space:]]+/?$" .) -}}
{{- fail "control.publicUrls entries must be HTTP(S) origins without paths, credentials, queries or fragments" -}}
{{- end -}}
{{- end -}}
schema_version = 1

[server]
public_urls = {{ .Values.control.publicUrls | toJson }}
trust_proxy_headers = {{ .Values.control.trustProxyHeaders }}
internal_url = {{ printf "http://%s.%s.svc.cluster.local:%v" (include "tali.componentName" (dict "root" . "component" "control")) .Release.Namespace .Values.control.service.port | toJson }}
internal_url_managed = true

[database]
url = {{ include "tali.databaseUrl" . | toJson }}

[auth]
secret = {{ (include "tali.credential" "authSecret") | toJson }}

[auth.local]
initial_platform_administrator_username = {{ required "auth.local.username is required" .Values.auth.local.username | toJson }}
initial_platform_administrator_email = {{ required "auth.local.email is required" .Values.auth.local.email | toJson }}
initial_platform_administrator_password = {{ (include "tali.credential" "initialPlatformAdministratorPassword") | toJson }}

{{- $ssoAuth := .Values.auth.sso | default dict }}
[auth.sso]
group_prefix = {{ if hasKey $ssoAuth "groupPrefix" }}{{ $ssoAuth.groupPrefix | toJson }}{{ else }}"TALI_"{{ end }}
{{- range $binding := ($ssoAuth.staticRoleBindings | default list) }}

[[auth.sso.static_role_bindings]]
group = {{ required "auth.sso.staticRoleBindings[].group is required" $binding.group | toJson }}
scope = {{ required "auth.sso.staticRoleBindings[].scope is required" $binding.scope | toJson }}
{{- with $binding.department }}
department = {{ . | toJson }}
{{- end }}
{{- with $binding.project }}
project = {{ . | toJson }}
{{- end }}
role = {{ required "auth.sso.staticRoleBindings[].role is required" $binding.role | toJson }}
enabled = {{ if hasKey $binding "enabled" }}{{ $binding.enabled }}{{ else }}true{{ end }}
{{- end }}

[runner]
url = "http://embedded.tali.local"
token = {{ (include "tali.credential" "runnerToken") | toJson }}

[litellm]
url = {{ printf "http://%s.%s.svc.cluster.local:%v" (include "tali.componentName" (dict "root" . "component" "litellm")) .Release.Namespace .Values.litellm.service.port | toJson }}
master_key = {{ (include "tali.credential" "litellmMasterKey") | toJson }}

[runtime_namespaces]
enabled = true
cluster_id = {{ .Values.projectRuntimeNamespaces.clusterId | toJson }}

[demo_agents]
image = {{ include "tali.runtimeImage" (dict "root" . "image" .Values.images.exampleMcp) | toJson }}
imagePullPolicy = {{ .Values.images.exampleMcp.pullPolicy | toJson }}
imagePullSecrets = {{ include "tali.tomlValue" .Values.global.imagePullSecrets }}

[service_api]
{{- if eq (include "tali.controlPlaneMcpEnabled" .) "true" }}
control_plane_mcp_token = {{ (include "tali.credential" "controlPlaneApiToken") | toJson }}
{{- else }}
control_plane_mcp_token = ""
{{- end }}
{{- if eq (include "tali.controlPlaneMcpEnabled" .) "true" }}
{{- $cpCfg := .Values.controlPlaneMcp | default dict }}

[[builtin_mcp_servers]]
id = "tali-control-plane-mcp"
name = "TaskLattice Relay Control Plane"
alias = "control_plane"
description = "Standalone Control Plane MCP server exposing Project-scoped Agent, Durable Memory, Access Policy, Model Routing, and Catalog management tools."
category = "Technical"
endpoint = {{ default (printf "http://%s.%s.svc.cluster.local:%v/mcp/{projectId}" (include "tali.componentName" (dict "root" . "component" "control-plane-mcp")) .Release.Namespace (include "tali.controlPlaneMcpPort" .)) $cpCfg.externalEndpoint | toJson }}
auth_type = "bearer_token"
auth_reference = {{ default (printf "k8s://%s/%s#token" .Release.Namespace (include "tali.controlPlaneMcpSecretName" .)) $cpCfg.externalAuthReference | toJson }}
internal_network_only = true
{{- end }}

[metrics]
token = {{ (include "tali.credential" "metricsToken") | toJson }}

[memory]
enabled = {{ and .Values.features.durableMemory.enabled .Values.hindsight.enabled }}
projectAllowlist = {{ .Values.features.durableMemory.projectAllowlist | toJson }}
baseUrl = {{ include "tali.hindsightUrl" . | toJson }}
apiKey = {{ (include "tali.credential" "hindsightApiKey") | toJson }}
routerToken = {{ (include "tali.credential" "hindsightRouterToken") | toJson }}
embeddingDimensions = {{ .Values.hindsight.models.embeddingDimensions }}
recallTimeoutMs = {{ .Values.hindsight.runtimeRecallTimeoutMs }}

{{- end }}

{{- define "tali.workerConfig" -}}
{{- $argocd := default dict .Values.projectRuntimeNamespaces.argocd -}}
{{- $docling := default dict .Values.control.worker.docling -}}
[worker]
healthPort = {{ .Values.control.worker.healthPort }}
role = "tali-control-worker"
[worker.docling]
enabled = {{ or .Values.docling.enabled (not (empty $docling.url)) }}
baseUrl = {{ default (printf "http://%s:%v" (include "tali.componentName" (dict "root" . "component" "docling")) .Values.docling.service.port) $docling.url | toJson }}
apiKey = {{ default "" $docling.apiKey | toJson }}

[worker.resource_ownership]
controlRelease = {{ .Release.Name | toJson }}
controlNamespace = {{ .Release.Namespace | toJson }}
controlServiceAccount = {{ include "tali.serviceAccountName" . | toJson }}
enabled = true
sourceTrackingId = {{ default "" $argocd.sourceTrackingId | toJson }}
installationId = {{ default "" $argocd.installationId | toJson }}

[worker.openshift]
enabled = {{ .Values.openshift.enabled }}
imageSourceNamespace = {{ include "tali.imageSourceNamespace" . | toJson }}
imagePullReadyTimeoutMs = {{ .Values.openshift.imagePullReadyTimeoutMs | default 120000 }}
manageTenantScc = {{ include "tali.manageTenantScc" . }}
{{- with .Values.openshift.imageRegistryHost }}
imageRegistryHost = {{ . | toJson }}
{{- end }}

[worker.project_openshell]
enabled = true
targetRouting = true
chart = "/opt/tali/helm/openshell.tgz"
certgenActiveDeadlineSeconds = {{ .Values.projectOpenShell.certgenActiveDeadlineSeconds }}
helmTimeoutSeconds = {{ .Values.projectOpenShell.helmTimeoutSeconds }}
helmProcessTimeoutSeconds = {{ .Values.projectOpenShell.helmProcessTimeoutSeconds }}
releaseName = "openshell"
serviceNamePrefix = "openshell-"
gatewayImageRepository = {{ include "tali.runtimeImageReference" (dict "root" . "reference" .Values.openshell.image.repository "repositoryOnly" true) | toJson }}
gatewayImageTag = {{ .Values.openshell.image.tag | toJson }}
gatewayResources = {{ include "tali.tomlValue" .Values.openshell.resources }}
gatewayPodSecurityContext = {{ include "tali.tomlValue" .Values.openshell.podSecurityContext }}
gatewaySecurityContext = {{ include "tali.tomlValue" .Values.openshell.securityContext }}
imagePullSecrets = {{ include "tali.tomlValue" .Values.openshell.imagePullSecrets }}
imagePullPolicy = {{ .Values.openshell.image.pullPolicy | toJson }}
supervisorImageRepository = {{ include "tali.runtimeImageReference" (dict "root" . "reference" .Values.openshell.supervisor.image.repository "repositoryOnly" true) | toJson }}
supervisorImageTag = {{ .Values.openshell.supervisor.image.tag | toJson }}
supervisorImagePullPolicy = {{ .Values.openshell.supervisor.image.pullPolicy | toJson }}
sandboxImage = {{ include "tali.runtimeImageReference" (dict "root" . "reference" (.Values.openshell.server.sandboxImage | default (include "tali.image" (dict "root" . "image" .Values.images.hermesSandbox)))) | toJson }}
sandboxRuntimeImage = {{ include "tali.runtimeImageReference" (dict "root" . "reference" .Values.openshell.sandboxRuntime.image) | toJson }}
sandboxImages = {{ list (include "tali.runtimeImage" (dict "root" . "image" .Values.images.hermesSandbox)) (include "tali.runtimeImage" (dict "root" . "image" .Values.images.openclawSandbox)) (include "tali.runtimeImage" (dict "root" . "image" .Values.images.codexSandbox)) (include "tali.runtimeImage" (dict "root" . "image" .Values.images.claudeSandbox)) | toJson }}
sandboxImagePullPolicy = {{ .Values.openshell.server.sandboxImagePullPolicy | toJson }}
sandboxImagePullSecrets = {{ include "tali.tomlValue" .Values.openshell.server.sandboxImagePullSecrets }}
workspaceDefaultStorageSize = {{ .Values.projectOpenShell.workspace.storageSize | toJson }}
{{- with .Values.projectOpenShell.workspace.storageClass }}
workspaceStorageClass = {{ . | toJson }}
{{- end }}

[worker.project_runtime_bridge]
enabled = {{ .Values.projectRuntimeBridge.enabled }}
image = {{ include "tali.runtimeImage" (dict "root" . "image" .Values.images.control) | toJson }}
imagePullPolicy = {{ .Values.images.control.pullPolicy | toJson }}
revision = {{ default .Chart.AppVersion .Values.global.rolloutRevision | toJson }}
imagePullSecrets = {{ include "tali.tomlValue" .Values.global.imagePullSecrets }}
resources = {{ include "tali.tomlValue" .Values.projectRuntimeBridge.resources }}

[worker.expert_agent_runtime]
enabled = {{ and .Values.projectRuntimeBridge.enabled .Values.expertAgentRuntime.enabled }}
image = {{ include "tali.runtimeImage" (dict "root" . "image" .Values.images.expertAgentRuntime) | toJson }}
imagePullPolicy = {{ .Values.images.expertAgentRuntime.pullPolicy | toJson }}
revision = {{ default .Chart.AppVersion .Values.global.rolloutRevision | toJson }}
imagePullSecrets = {{ include "tali.tomlValue" .Values.global.imagePullSecrets }}
resources = {{ include "tali.tomlValue" .Values.expertAgentRuntime.resources }}

[worker.self_hosted_mcp]
k8sReadonlyClusterRole = {{ include "tali.selfHostedK8sReadonlyClusterRoleName" . | toJson }}
argoWorkflowsReadonlyClusterRole = {{ include "tali.selfHostedArgoWorkflowsReadonlyClusterRoleName" . | toJson }}
imagePullPolicy = {{ .Values.images.control.pullPolicy | toJson }}
imagePullSecrets = {{ include "tali.tomlValue" .Values.global.imagePullSecrets }}
{{- end }}

{{- define "tali.controlConfigChecksum" -}}
{{- include "tali.controlConfig" . | sha256sum -}}
{{- end }}

{{- define "tali.runnerSecretChecksum" -}}
{{- include "tali.runnerConfig" . | sha256sum -}}
{{- end }}

{{/* Exact resource APIs required to install the pinned official OpenShell chart. */}}
{{- define "tali.manageTenantScc" -}}
{{- if kindIs "invalid" .Values.openshift.manageTenantScc -}}true
{{- else if not (kindIs "bool" .Values.openshift.manageTenantScc) -}}
{{- fail "openshift.manageTenantScc must be a boolean" -}}
{{- else -}}{{ .Values.openshift.manageTenantScc }}{{- end -}}
{{- end -}}

{{- define "tali.projectOpenShellControllerRules" -}}
- apiGroups: [""]
  resources: ["configmaps", "persistentvolumeclaims", "secrets", "serviceaccounts", "services"]
  verbs: ["get", "list", "watch", "create", "update", "patch", "delete"]
- apiGroups: [""]
  resources: ["events"]
  verbs: ["get", "list", "watch"]
- apiGroups: [""]
  resources: ["pods"]
  verbs: ["get", "list", "watch", "create", "patch", "delete"]
- apiGroups: [""]
  resources: ["nodes"]
  verbs: ["get", "list", "watch"]
- apiGroups: ["node.k8s.io"]
  resources: ["runtimeclasses"]
  verbs: ["get"]
- apiGroups: ["scheduling.k8s.io"]
  resources: ["priorityclasses"]
  verbs: ["get"]
- apiGroups: ["authentication.k8s.io"]
  resources: ["tokenreviews"]
  verbs: ["create"]
- apiGroups: ["agents.x-k8s.io"]
  resources: ["sandboxes", "sandboxes/status"]
  verbs: ["get", "list", "watch", "create", "update", "patch", "delete"]
- apiGroups: ["apps"]
  resources: ["deployments", "replicasets", "statefulsets"]
  verbs: ["get", "list", "watch", "create", "update", "patch", "delete"]
- apiGroups: ["networking.k8s.io"]
  resources: ["networkpolicies"]
  verbs: ["get", "list", "watch", "create", "update", "patch", "delete"]
- apiGroups: ["batch"]
  resources: ["jobs"]
  verbs: ["get", "list", "watch", "create", "update", "patch", "delete"]
- apiGroups: ["rbac.authorization.k8s.io"]
  resources: ["roles", "rolebindings", "clusterroles", "clusterrolebindings"]
  verbs: ["get", "list", "watch", "create", "update", "patch", "delete"]
{{- end -}}

{{- define "tali.postgresqlSecretChecksum" -}}
{{- include "tali.credential" "postgresPassword" | sha256sum -}}
{{- end }}

{{- define "tali.litellmSecretChecksum" -}}
{{- printf "%s:%s:%s:%s:%s" (include "tali.credential" "litellmMasterKey") (include "tali.databaseUrl" .) .Values.litellmAdministration.username (include "tali.credential" "litellmUiPassword") (include "tali.credential" "litellmSaltKey") | sha256sum -}}
{{- end }}

{{- define "tali.keycloakSecretChecksum" -}}
{{- printf "%s:%s:%s" (include "tali.credential" "keycloakAdminPassword") (include "tali.credential" "keycloakClientSecret") (include "tali.credential" "keycloakTestUserPassword") | sha256sum -}}
{{- end }}

{{- define "tali.doclingConfig" -}}
artifacts_path: /var/lib/docling/models/artifacts
eng_kind: local
eng_loc_num_workers: 1
max_file_size: {{ .Values.docling.maxFileSize | int64 }}
max_num_pages: {{ .Values.docling.maxNumPages }}
max_sync_wait: {{ .Values.docling.maxSyncWaitSeconds }}
{{- end }}

{{- define "tali.runnerConfig" -}}
{{- $server := dict "host" "0.0.0.0" "port" 9090 "token" ((include "tali.credential" "runnerToken")) "mode" "openshell-kubernetes" "shutdownTimeoutMs" 540000 -}}
{{- $sandbox := dict "cpu" (.Values.runner.sandbox.cpu | toString) "memory" .Values.runner.sandbox.memory "images" (dict "hermes" (include "tali.runtimeImage" (dict "root" . "image" .Values.images.hermesSandbox)) "openclaw" (include "tali.runtimeImage" (dict "root" . "image" .Values.images.openclawSandbox)) "codex" (include "tali.runtimeImage" (dict "root" . "image" .Values.images.codexSandbox)) "claude" (include "tali.runtimeImage" (dict "root" . "image" .Values.images.claudeSandbox))) -}}
{{- with .Values.runner.sandbox.cpuRequest -}}{{- $_ := set $sandbox "cpuRequest" (. | toString) -}}{{- end -}}
{{- with .Values.runner.sandbox.memoryRequest -}}{{- $_ := set $sandbox "memoryRequest" (. | toString) -}}{{- end -}}
{{- $runtime := dict "startTimeoutMs" .Values.runner.startTimeoutMs "projectTargetRouting" true "gatewayEndpointTemplate" "http://openshell-{namespace}.{namespace}.svc.cluster.local:8080" "serviceBaseUrl" "http://openshell.localhost:8080" "nemoclawVersion" .Values.projectOpenShell.nemoclawVersion "kubernetesServiceCidrs" (splitList "," .Values.runner.kubernetesServiceCidrs) "sandbox" $sandbox -}}
{{- dict "schemaVersion" 1 "server" $server "openshell" $runtime | toPrettyJson -}}
{{- end }}

{{- define "tali.imageSourceNamespace" -}}
{{- $source := default .Release.Namespace .Values.openshift.imageSourceNamespace -}}
{{- if or (gt (len $source) 63) (not (regexMatch "^[a-z0-9]([-a-z0-9]*[a-z0-9])?$" $source)) -}}
{{- fail "openshift.imageSourceNamespace must be a valid namespace" -}}
{{- end -}}
{{- $source -}}
{{- end -}}
