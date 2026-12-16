import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  agentPlatforms,
  mapAgentPlatforms,
  providerPresets,
  type AgentPlatformId,
  type PlatformInfrastructureValidationView,
  type PlatformSettingsView,
  type ValidatePlatformInfrastructureSettingsInput,
} from "@tali/contracts";
import {
  Box,
  CheckCircle2,
  ChevronDown,
  Container,
  Database,
  PlugZap,
  RotateCcw,
  Save,
  Search,
  ServerCog,
  ShieldCheck,
} from "lucide-react";
import { AgentPlatformIcon } from "@/components/agents/agent-platform-icon";
import { SettingsSection } from "@/components/layout/settings-section";
import { ProviderIcon } from "@/components/providers/provider-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import {
  platformSettingsQueryKey,
  updatePlatformInfrastructureSettings,
  updatePlatformSettings,
  validatePlatformInfrastructureSettings,
} from "@/services/platform-settings";
import {
  SaveButton,
  settingsInput,
  type SettingsEditorProps,
} from "./settings-primitives";

export function InfrastructureSettings({ settings }: { settings: PlatformSettingsView }) {
  const queryClient = useQueryClient();
  const current = settings.infrastructure;
  const [controlInternalUrl, setControlInternalUrl] = useState(current.controlInternalUrl);
  const [runnerUrl, setRunnerUrl] = useState(current.runner.url);
  const [runnerToken, setRunnerToken] = useState("");
  const [litellmUrl, setLitellmUrl] = useState(current.litellm.url);
  const [litellmMasterKey, setLitellmMasterKey] = useState("");
  const [namespacesEnabled, setNamespacesEnabled] = useState(
    current.runtimeNamespaces.enabled,
  );
  const [clusterId, setClusterId] = useState(current.runtimeNamespaces.clusterId);
  const validate = useMutation({
    mutationFn: validatePlatformInfrastructureSettings,
  });
  const save = useMutation({
    mutationFn: updatePlatformInfrastructureSettings,
    onSuccess: (updated) => {
      queryClient.setQueryData<PlatformSettingsView>(
        platformSettingsQueryKey,
        (value) => value ? { ...value, infrastructure: updated } : value,
      );
      setControlInternalUrl(updated.controlInternalUrl);
      setRunnerUrl(updated.runner.url);
      setRunnerToken("");
      setLitellmUrl(updated.litellm.url);
      setLitellmMasterKey("");
      setNamespacesEnabled(updated.runtimeNamespaces.enabled);
      setClusterId(updated.runtimeNamespaces.clusterId);
      validate.reset();
    },
  });
  const draft = useMemo<ValidatePlatformInfrastructureSettingsInput>(() => ({
    controlInternalUrl: controlInternalUrl.trim(),
    runner: {
      url: runnerUrl.trim(),
      token: runnerToken
        ? { action: "replace", value: runnerToken }
        : { action: "preserve" },
    },
    litellm: {
      url: litellmUrl.trim(),
      masterKey: litellmMasterKey
        ? { action: "replace", value: litellmMasterKey }
        : { action: "preserve" },
    },
    runtimeNamespaces: {
      enabled: namespacesEnabled,
      clusterId: clusterId.trim(),
    },
  }), [
    clusterId,
    controlInternalUrl,
    litellmMasterKey,
    litellmUrl,
    namespacesEnabled,
    runnerToken,
    runnerUrl,
  ]);
  const dirty =
    draft.controlInternalUrl !== current.controlInternalUrl
    || draft.runner.url !== current.runner.url
    || Boolean(runnerToken)
    || draft.litellm.url !== current.litellm.url
    || Boolean(litellmMasterKey)
    || draft.runtimeNamespaces.enabled !== current.runtimeNamespaces.enabled
    || draft.runtimeNamespaces.clusterId !== current.runtimeNamespaces.clusterId;
  const complete = Boolean(
    draft.controlInternalUrl
    && draft.runner.url
    && (current.runner.tokenConfigured || runnerToken)
    && draft.litellm.url
    && (current.litellm.masterKeyConfigured || litellmMasterKey)
    && draft.runtimeNamespaces.clusterId,
  );
  const change = <T,>(setter: (value: T) => void, value: T) => {
    setter(value);
    validate.reset();
    save.reset();
  };
  const validation = validate.data;

  return (
    <SettingsSection
      title="Infrastructure"
      description="Validate all connections before applying infrastructure changes."
      action={<Badge variant="outline" className="h-8 text-muted-foreground"><PlugZap />Validation required</Badge>}
    >
      <div className="grid gap-8 xl:grid-cols-2 xl:gap-x-10">
        <fieldset className="min-w-0 space-y-4">
          <legend className="flex items-center gap-2 text-sm font-semibold">
            <ServerCog className="size-4 text-muted-foreground" />
            Control and Runner
          </legend>
          <p className="text-xs leading-5 text-muted-foreground">
            Control uses its internal URL for Sandbox callbacks. Runner credentials stay encrypted and are never returned to the browser.
          </p>
          <div className="space-y-2">
            <Label htmlFor="infrastructure-control-url">Control internal URL</Label>
            <Input
              id="infrastructure-control-url"
              type="url"
              className="h-11 font-mono text-xs"
              value={controlInternalUrl}
              readOnly={current.controlInternalUrlManaged}
              onChange={(event) => change(setControlInternalUrl, event.target.value)}
              placeholder="http://tali-relay-control:38080"
            />
            {current.controlInternalUrlManaged ? <p className="text-xs text-muted-foreground">Managed by deployment configuration. Update the Control Service through Helm Values.</p> : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="infrastructure-runner-url">Runner URL</Label>
              <Input
                id="infrastructure-runner-url"
                type="url"
                className="h-11 font-mono text-xs"
                value={runnerUrl}
                onChange={(event) => change(setRunnerUrl, event.target.value)}
                placeholder="http://tali-relay-runner:9090"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="infrastructure-runner-token">Runner token</Label>
              <Input
                id="infrastructure-runner-token"
                type="password"
                autoComplete="new-password"
                className="h-11 font-mono text-xs"
                value={runnerToken}
                onChange={(event) => change(setRunnerToken, event.target.value)}
                placeholder={current.runner.tokenConfigured ? "Leave blank to keep current token" : "Enter Runner token"}
              />
            </div>
          </div>
        </fieldset>

        <fieldset className="min-w-0 space-y-4">
          <legend className="flex items-center gap-2 text-sm font-semibold">
            <Database className="size-4 text-muted-foreground" />
            LiteLLM gateway
          </legend>
          <p className="text-xs leading-5 text-muted-foreground">
            Validation calls LiteLLM's authenticated health endpoint. The master key is encrypted before it is stored.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="infrastructure-litellm-url">LiteLLM URL</Label>
              <Input
                id="infrastructure-litellm-url"
                type="url"
                className="h-11 font-mono text-xs"
                value={litellmUrl}
                onChange={(event) => change(setLitellmUrl, event.target.value)}
                placeholder="http://tali-relay-litellm:4000"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="infrastructure-litellm-key">Master key</Label>
              <Input
                id="infrastructure-litellm-key"
                type="password"
                autoComplete="new-password"
                className="h-11 font-mono text-xs"
                value={litellmMasterKey}
                onChange={(event) => change(setLitellmMasterKey, event.target.value)}
                placeholder={current.litellm.masterKeyConfigured ? "Leave blank to keep current key" : "Enter LiteLLM master key"}
              />
            </div>
          </div>
        </fieldset>

        <fieldset className="min-w-0 space-y-4 xl:col-span-2">
          <legend className="flex items-center gap-2 text-sm font-semibold">
            <Box className="size-4 text-muted-foreground" />
            Runtime Namespaces
          </legend>
          <p className="max-w-3xl text-xs leading-5 text-muted-foreground">
            New Projects receive a stable 16-character Kubernetes Namespace that is also valid as an OpenShell Workspace. Validation prevents changing the cluster identity while existing Runtime Targets belong to another cluster.
          </p>
          <div className="grid gap-4 md:grid-cols-[minmax(13rem,0.7fr)_minmax(13rem,1fr)] md:items-end">
            <label className="flex min-h-11 items-center justify-between gap-4 rounded-md border px-3 py-2">
              <span>
                <span className="block text-sm font-medium">Manage Namespaces</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">Applies to new Projects</span>
              </span>
              <Switch
                checked={namespacesEnabled}
                onCheckedChange={(value) => change(setNamespacesEnabled, value)}
                aria-label="Manage Runtime Namespaces"
              />
            </label>
            <div className="space-y-2">
              <Label htmlFor="infrastructure-cluster-id">Cluster ID</Label>
              <Input
                id="infrastructure-cluster-id"
                className="h-11 font-mono text-xs"
                value={clusterId}
                onChange={(event) => change(setClusterId, event.target.value)}
                placeholder="in-cluster"
              />
            </div>
          </div>
        </fieldset>
      </div>

      {validation ? <InfrastructureValidationSummary validation={validation} /> : null}
      {validate.error ? (
        <p className="mt-6 border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">
          {validate.error.message}
        </p>
      ) : null}
      {save.isSuccess ? (
        <p className="mt-6 flex items-center gap-2 border-l-2 border-emerald-500 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300" role="status">
          <CheckCircle2 className="size-4" />Infrastructure configuration saved.
        </p>
      ) : null}
      {save.error ? (
        <p className="mt-6 border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">
          {save.error.message}
        </p>
      ) : null}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
        <Button
          className="h-11"
          variant="outline"
          disabled={!complete || validate.isPending || save.isPending}
          onClick={() => validate.mutate(draft)}
        >
          {validate.isPending ? <Spinner /> : <ShieldCheck />}
          Validate configuration
        </Button>
        <Button
          className="h-11"
          variant="edit"
          disabled={!dirty || !validation || validate.isPending || save.isPending}
          onClick={() => validation && save.mutate({
            ...draft,
            validationToken: validation.validationToken,
          })}
        >
          {save.isPending ? <Spinner /> : <Save />}
          Save verified configuration
        </Button>
      </div>
    </SettingsSection>
  );
}

function InfrastructureValidationSummary({
  validation,
}: {
  validation: PlatformInfrastructureValidationView;
}) {
  const { locale, timeZone } = usePlatformFormatting();
  return (
    <div className="mt-6 border-l-2 border-emerald-500 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200" role="status">
      <p className="flex items-center gap-2 font-medium">
        <CheckCircle2 className="size-4" />Configuration validated
      </p>
      <p className="mt-1 text-xs leading-5">
        Control is healthy, Runner responded in {validation.runner.mode} mode, LiteLLM is reachable{validation.litellm.version ? ` (${validation.litellm.version})` : ""}, and {validation.runtimeNamespaces.existingTargetCount} existing Runtime Target{validation.runtimeNamespaces.existingTargetCount === 1 ? "" : "s"} match the cluster identity. Save before {new Date(validation.expiresAt).toLocaleTimeString(locale, { timeZone })}.
      </p>
    </div>
  );
}

export function RuntimeImagesSettings({ settings }: { settings: PlatformSettingsView }) {
  const queryClient = useQueryClient();
  const [images, setImages] = useState(() => mapAgentPlatforms(
    (platform) => settings.runtimeImages[platform.id] ?? "",
  ));
  const imageSave = useMutation({
    mutationFn: ({ platform, value }: { platform: AgentPlatformId; value: string }) =>
      updatePlatformSettings(settingsInput(settings, {
        runtimeImages: {
          ...settings.runtimeImages,
          [platform]: value.trim() || null,
        },
      })),
    onSuccess: (updated) => {
      queryClient.setQueryData(platformSettingsQueryKey, updated);
    },
  });
  const anySaving = imageSave.isPending;
  return (
    <SettingsSection
      title="Runtime sandbox images"
      description="Default images for new Instances. Existing Sandboxes keep their current image."
      action={<Badge variant="outline" className="h-8 text-muted-foreground"><Container />New Instances only</Badge>}
    >
      <div className="divide-y border-y">
        {agentPlatforms.map((platform) => (
          <RuntimeImageRow
            key={platform.id}
            effective={settings.effectiveRuntimeImages[platform.id]}
            error={imageSave.variables?.platform === platform.id ? imageSave.error : null}
            onChange={(value) => {
              imageSave.reset();
              setImages((current) => ({ ...current, [platform.id]: value }));
            }}
            onReset={() => {
              imageSave.reset();
              setImages((current) => ({ ...current, [platform.id]: "" }));
            }}
            onSave={() => imageSave.mutate({
              platform: platform.id,
              value: images[platform.id],
            })}
            overridden={settings.runtimeImages[platform.id] !== null}
            platform={platform.id}
            saved={imageSave.isSuccess && imageSave.variables?.platform === platform.id}
            saving={imageSave.isPending && imageSave.variables?.platform === platform.id}
            saveDisabled={anySaving}
            value={images[platform.id]}
            persistedValue={settings.runtimeImages[platform.id] ?? ""}
          />
        ))}
      </div>
      <p className="mt-5 border-l-2 border-amber-500 bg-amber-500/5 px-4 py-3 text-xs leading-5 text-amber-900 dark:text-amber-200">
        Use immutable tags or digests for release environments. Clearing an override returns that Runtime to the image supplied by the Runner deployment.
      </p>
    </SettingsSection>
  );
}

function RuntimeImageRow({
  effective,
  error,
  onChange,
  onReset,
  onSave,
  overridden,
  persistedValue,
  platform,
  saveDisabled,
  saved,
  saving,
  value,
}: {
  effective: string;
  error: Error | null;
  onChange: (value: string) => void;
  onReset: () => void;
  onSave: () => void;
  overridden: boolean;
  persistedValue: string;
  platform: AgentPlatformId;
  saveDisabled: boolean;
  saved: boolean;
  saving: boolean;
  value: string;
}) {
  const presentation = getAgentPlatformPresentation(platform);
  const dirty = value !== persistedValue;
  return (
    <div className="grid gap-5 py-5 lg:min-h-40 lg:grid-cols-[minmax(10rem,0.55fr)_minmax(0,1.45fr)_10rem] lg:grid-rows-[1.25rem_2.75rem_1.25rem_1.25rem] lg:gap-x-5 lg:gap-y-2 lg:py-4">
      <div className="flex min-w-0 items-start gap-3 lg:col-start-1 lg:row-start-2 lg:row-span-3 lg:self-start">
        <AgentPlatformIcon platform={presentation} className="size-12" imageClassName="size-9" />
        <span className="min-w-0">
          <strong className="block truncate text-sm" title={presentation.name}>{presentation.name}</strong>
          <Badge variant="outline" className={overridden ? "mt-2 border-primary/25 text-link" : "mt-2 text-muted-foreground"}>{overridden ? "Platform override" : "Deployment default"}</Badge>
        </span>
      </div>
      <div className="grid min-w-0 gap-2 lg:contents">
        <Label className="flex h-5 items-center lg:col-start-2 lg:row-start-1" htmlFor={`runtime-${platform}`}>Container image reference</Label>
        <Input id={`runtime-${platform}`} className="h-11 font-mono text-xs lg:col-start-2 lg:row-start-2" value={value} onChange={(event) => onChange(event.target.value)} placeholder={effective} />
        <div className="min-w-0 text-xs lg:col-start-2 lg:row-start-3 lg:self-center">
          <span className="text-muted-foreground">Current image</span>
          <code className="ml-2 break-all" title={effective}>{effective}</code>
        </div>
        <div className="min-h-5 lg:col-start-2 lg:row-start-4 lg:self-center">
          {saved && !dirty ? <p className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300" role="status"><CheckCircle2 className="size-3.5" />Image setting saved.</p> : null}
          {error ? <p className="line-clamp-1 text-xs text-destructive" title={error.message} role="alert">{error.message}</p> : null}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:contents">
        <Button variant="edit" className="h-11 lg:col-start-3 lg:row-start-2 lg:w-40" disabled={!dirty || saveDisabled} onClick={onSave}>
          {saving ? <Spinner /> : <Save />}
          Save image
        </Button>
        <Button className="h-11 lg:col-start-3 lg:row-start-3 lg:row-span-2 lg:w-40 lg:self-end" variant="outline" disabled={!value || saving} onClick={onReset}>
          <RotateCcw />
          Use deployment
        </Button>
      </div>
    </div>
  );
}

export function SandboxSettings({ settings }: { settings: PlatformSettingsView }) {
  const queryClient = useQueryClient();
  const [cpu, setCpu] = useState(settings.sandbox.cpu ?? "");
  const [memory, setMemory] = useState(settings.sandbox.memory ?? "");
  const [deletionTimeoutSeconds, setDeletionTimeoutSeconds] = useState(
    settings.runtimePolicy.namespaceDeletionTimeoutSeconds,
  );
  const defaultsSave = useMutation({
    mutationFn: () => updatePlatformSettings(settingsInput(settings, {
      sandbox: {
        cpu: cpu.trim() || null,
        memory: memory.trim() || null,
      },
    })),
    onSuccess: (updated) => {
      queryClient.setQueryData(platformSettingsQueryKey, updated);
    },
  });
  const policySave = useMutation({
    mutationFn: (namespaceDeletionTimeoutSeconds: number) =>
      updatePlatformSettings(settingsInput(settings, {
        runtimePolicy: { namespaceDeletionTimeoutSeconds },
      })),
    onSuccess: (updated) => {
      queryClient.setQueryData(platformSettingsQueryKey, updated);
    },
  });
  const cpuValid = !cpu.trim()
    || /^(?:[1-9]\d*m|[1-9]\d*(?:\.\d+)?|0\.\d+)$/.test(cpu.trim());
  const memoryValid = !memory.trim()
    || /^[1-9]\d*(?:\.\d+)?(?:Ki|Mi|Gi|Ti|K|M|G|T)?$/.test(memory.trim());
  const defaultsDirty = cpu !== (settings.sandbox.cpu ?? "")
    || memory !== (settings.sandbox.memory ?? "");
  const policyDirty = deletionTimeoutSeconds
    !== settings.runtimePolicy.namespaceDeletionTimeoutSeconds;
  const timeoutValid = Number.isInteger(deletionTimeoutSeconds)
    && deletionTimeoutSeconds >= 10
    && deletionTimeoutSeconds <= 1_800;
  const anySaving = defaultsSave.isPending || policySave.isPending;
  const runtime = settings.sandboxRuntime;
  const deploymentRows = [
    ["Runner mode", runtime.mode ?? "Unavailable", "Deployment"],
    ["Gateway endpoint", runtime.gatewayEndpoint ?? "Unavailable", "Deployment"],
    ["Workspace", runtime.workspace ?? "Unavailable", "Deployment"],
    ["Service route base", runtime.serviceBaseUrl ?? "Unavailable", "Deployment"],
    [
      "Kubernetes service CIDRs",
      runtime.kubernetesServiceCidrs?.join(", ") ?? "Unavailable",
      "Deployment",
    ],
    ["Gateway image", runtime.gatewayImage ?? "Unavailable", "Deployment"],
    ["Supervisor image", runtime.supervisorImage ?? "Unavailable", "Deployment"],
    [
      "OpenShell base image",
      runtime.defaultImage ?? "Unavailable",
      runtime.defaultImagePullPolicy
        ? `Deployment · ${runtime.defaultImagePullPolicy}`
        : "Deployment",
    ],
    [
      "Gateway transport security",
      runtime.tlsDisabled === undefined
        ? "Unavailable"
        : runtime.tlsDisabled
          ? "TLS disabled"
          : "TLS enabled",
      "Deployment",
    ],
  ] as const;

  return (
    <SettingsSection
      title="Sandbox"
      description="Resource defaults for new Sandboxes. Existing Sandboxes are unchanged."
      action={(
        <Badge
          variant="outline"
          className={runtime.available
            ? "h-8 border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
            : "h-8 text-muted-foreground"}
        >
          <Box />
          {runtime.available ? "OpenShell connected" : "OpenShell unavailable"}
        </Badge>
      )}
    >
      <div className="border-y">
        <div className="grid gap-5 py-5 lg:min-h-40 lg:grid-cols-[minmax(12rem,0.55fr)_minmax(11.5rem,0.725fr)_minmax(11.5rem,0.725fr)_10rem] lg:grid-rows-[1.25rem_2.75rem_1.25rem_1.25rem] lg:gap-x-4 lg:gap-y-2 lg:py-4">
          <div className="flex min-w-0 items-start gap-3 lg:col-start-1 lg:row-start-2 lg:row-span-3 lg:self-start">
            <span className="grid size-12 shrink-0 place-items-center rounded-md border bg-muted/25 text-muted-foreground">
              <Box className="size-5" />
            </span>
            <span className="min-w-0">
              <strong className="block truncate text-sm">OpenShell resources</strong>
              <span className="mt-0.5 block text-xs text-muted-foreground">New Sandboxes only</span>
              <Badge variant="outline" className={settings.sandbox.cpu || settings.sandbox.memory ? "mt-2 border-primary/25 text-link" : "mt-2 text-muted-foreground"}>
                {settings.sandbox.cpu || settings.sandbox.memory
                  ? "Platform override"
                  : "Deployment default"}
              </Badge>
            </span>
          </div>
          <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:contents">
            <div className="grid gap-2 lg:contents">
              <Label className="flex h-5 items-center lg:col-start-2 lg:row-start-1" htmlFor="sandbox-cpu">CPU</Label>
              <Input
                id="sandbox-cpu"
                className="h-11 font-mono text-xs lg:col-start-2 lg:row-start-2"
                value={cpu}
                placeholder={settings.effectiveSandbox.cpu}
                aria-invalid={!cpuValid}
                onChange={(event) => {
                  defaultsSave.reset();
                  setCpu(event.target.value);
                }}
              />
              <p className="text-xs text-muted-foreground lg:col-start-2 lg:row-start-3 lg:self-center">
                Effective <code className="ml-1">{cpu || settings.effectiveSandbox.cpu}</code>
              </p>
            </div>
            <div className="grid gap-2 lg:contents">
              <Label className="flex h-5 items-center lg:col-start-3 lg:row-start-1" htmlFor="sandbox-memory">Memory</Label>
              <Input
                id="sandbox-memory"
                className="h-11 font-mono text-xs lg:col-start-3 lg:row-start-2"
                value={memory}
                placeholder={settings.effectiveSandbox.memory}
                aria-invalid={!memoryValid}
                onChange={(event) => {
                  defaultsSave.reset();
                  setMemory(event.target.value);
                }}
              />
              <p className="text-xs text-muted-foreground lg:col-start-3 lg:row-start-3 lg:self-center">
                Effective <code className="ml-1">{memory || settings.effectiveSandbox.memory}</code>
              </p>
            </div>
            <div className="min-h-5 text-xs sm:col-span-2 lg:col-start-2 lg:col-span-2 lg:row-start-4 lg:self-center">
              {!cpuValid || !memoryValid ? (
                <p className="text-destructive" role="alert">
                  Use Kubernetes quantities such as 500m CPU and 2Gi memory.
                </p>
              ) : defaultsSave.isSuccess && !defaultsDirty ? (
                <p className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300" role="status">
                  <CheckCircle2 className="size-3.5" />Sandbox defaults saved.
                </p>
              ) : defaultsSave.error ? (
                <p className="text-destructive" role="alert">{defaultsSave.error.message}</p>
              ) : null}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 lg:contents">
            <Button
              className="h-11 lg:col-start-4 lg:row-start-2 lg:w-40"
              variant="edit"
              disabled={!defaultsDirty || !cpuValid || !memoryValid || anySaving}
              onClick={() => defaultsSave.mutate()}
            >
              {defaultsSave.isPending ? <Spinner /> : <Save />}
              Save defaults
            </Button>
            <Button
              className="h-11 lg:col-start-4 lg:row-start-3 lg:row-span-2 lg:w-40 lg:self-end"
              variant="outline"
              disabled={(!cpu && !memory) || anySaving}
              onClick={() => {
                defaultsSave.reset();
                setCpu("");
                setMemory("");
              }}
            >
              <RotateCcw />
              Use deployment
            </Button>
          </div>
        </div>
      </div>

      <div className="mt-7">
        <div>
          <h3 className="text-sm font-semibold">Project Sandbox lifecycle</h3>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
            This platform policy applies when Relay waits for a Project Runtime Namespace to be deleted.
          </p>
        </div>
        <div className="mt-4 grid gap-2 lg:grid-cols-[minmax(0,1fr)_10rem] lg:grid-rows-[1.25rem_2.75rem_auto] lg:gap-x-4">
          <Label className="flex h-5 items-center lg:col-start-1 lg:row-start-1" htmlFor="sandbox-namespace-deletion-timeout">Namespace deletion timeout</Label>
          <div className="flex max-w-md items-center gap-3 lg:col-start-1 lg:row-start-2">
            <Input
              id="sandbox-namespace-deletion-timeout"
              type="number"
              min={10}
              max={1800}
              className="h-11"
              value={deletionTimeoutSeconds}
              aria-invalid={!timeoutValid}
              onChange={(event) => {
                policySave.reset();
                setDeletionTimeoutSeconds(Number(event.target.value));
              }}
            />
            <span className="shrink-0 text-sm text-muted-foreground">seconds</span>
          </div>
          <Button
            className="h-11 w-full lg:col-start-2 lg:row-start-2 lg:w-40"
            variant="edit"
            disabled={!policyDirty || !timeoutValid || anySaving}
            onClick={() => policySave.mutate(deletionTimeoutSeconds)}
          >
            {policySave.isPending ? <Spinner /> : <Save />}
            Save policy
          </Button>
          <div className="max-w-md space-y-1 text-xs leading-5 lg:col-start-1 lg:row-start-3">
            <p className="text-muted-foreground">
              Allowed range: 10–1,800 seconds. Active deletion jobs read the latest Platform revision.
            </p>
            {!timeoutValid ? <p className="text-destructive" role="alert">Enter a whole number from 10 to 1,800.</p> : null}
            {policySave.isSuccess && !policyDirty ? <p className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300" role="status"><CheckCircle2 className="size-3.5" />Lifecycle policy saved.</p> : null}
            {policySave.error ? <p className="text-destructive" role="alert">{policySave.error.message}</p> : null}
          </div>
        </div>
      </div>

      <details className="group mt-7 border-t pt-6">
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-4 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <div>
            <h3 className="text-sm font-semibold">OpenShell deployment configuration</h3>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
              Cluster-owned values are visible here for diagnosis but remain read-only. Agent images are resolved when a Sandbox starts and remain editable in Runtime.
            </p>
          </div>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="mt-4 flex justify-end">
          <Button asChild variant="outline" className="h-11 shrink-0">
            <Link to="/platform/settings" search={{ section: "runtime" }}>
              <Container />
              Edit Agent images
            </Link>
          </Button>
        </div>
        <dl className="mt-5 divide-y border-y">
          {agentPlatforms.map((platform) => (
            <SandboxReadOnlyRow
              key={platform.id}
              label={`${platform.name} Agent image`}
              value={settings.effectiveRuntimeImages[platform.id]}
              source="Runtime setting"
            />
          ))}
          {deploymentRows.map(([label, value, source]) => (
            <SandboxReadOnlyRow key={label} label={label} value={value} source={source} />
          ))}
        </dl>
      </details>
    </SettingsSection>
  );
}

function SandboxReadOnlyRow({ label, source, value }: { label: string; source: string; value: string }) {
  return (
    <div className="grid min-h-16 gap-2 py-3 sm:grid-cols-[13rem_minmax(0,1fr)_auto] sm:items-center">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-all font-mono text-xs">{value}</dd>
      <dd><Badge variant="outline" className="text-muted-foreground">{source}</Badge></dd>
    </div>
  );
}

export function ModelProviderSettings({ onSave, saving, settings }: SettingsEditorProps) {
  const [enabled, setEnabled] = useState(() => new Set(settings.enabledProviderKinds));
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLowerCase();
  const visible = providerPresets.filter((provider) => `${provider.name} ${provider.category} ${provider.description}`.toLowerCase().includes(normalized));
  const nextKinds = providerPresets.map((provider) => provider.id).filter((id) => enabled.has(id));
  const dirty = JSON.stringify(nextKinds) !== JSON.stringify(settings.enabledProviderKinds);
  return (
    <SettingsSection
      title="Model Provider admission"
      description="Provider types available to Projects. Credentials and models stay within each Project."
      action={<SaveButton dirty={dirty} saving={saving} onClick={() => onSave(settingsInput(settings, { enabledProviderKinds: nextKinds }))} />}
    >
      <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative max-w-md flex-1">
          <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground" />
          <Input className="h-11 pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search Provider catalog…" />
        </div>
        <span className="text-xs text-muted-foreground">{enabled.size} enabled · {providerPresets.length - enabled.size} blocked</span>
      </div>
      <div className="divide-y">
        {visible.map((provider) => {
          const checked = enabled.has(provider.id);
          return (
            <div key={provider.id} className="grid min-h-[76px] gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-center">
              <div className="flex min-w-0 items-center gap-3">
                <ProviderIcon presetId={provider.id} className="size-10 shrink-0" />
                <span className="min-w-0">
                  <strong className="block truncate text-sm">{provider.name}</strong>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">{provider.description}</span>
                </span>
              </div>
              <Badge variant="outline" className="w-fit">{provider.category}</Badge>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 sm:justify-end">
                <span className="text-xs font-medium">{checked ? "Allowed" : "Blocked"}</span>
                <Switch
                  checked={checked}
                  onCheckedChange={(next) => setEnabled((current) => {
                    const copy = new Set(current);
                    if (next) copy.add(provider.id);
                    else copy.delete(provider.id);
                    return copy;
                  })}
                  aria-label={`${checked ? "Disable" : "Enable"} ${provider.name}`}
                />
              </label>
            </div>
          );
        })}
      </div>
    </SettingsSection>
  );
}
