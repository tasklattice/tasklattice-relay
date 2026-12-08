import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  K8S_DNS_LABEL_MAX_LENGTH,
  createK8sResourceNameSchema,
  normalizeK8sResourceName,
  type AgentGardenEntry,
  type AgentGardenRuntimeInstance,
} from "@tali/contracts";
import { ArrowRight, Boxes, Server, Sparkles } from "lucide-react";
import {
  EntityDetailList,
  EntitySheet,
} from "@/components/shared/entity-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useCurrentProjectId } from "@/hooks/use-project";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";
import { AgentGardenIcon } from "./agent-garden-icon";

const instanceNameSchema = createK8sResourceNameSchema(2, K8S_DNS_LABEL_MAX_LENGTH);

function defaultInstanceName(
  agent: AgentGardenEntry,
  existingCount: number,
): string {
  const base = normalizeK8sResourceName(agent.name) || "agent-instance";
  if (agent.source !== "PROJECT_DEVELOPED" || existingCount === 0) {
    return base.slice(0, K8S_DNS_LABEL_MAX_LENGTH);
  }
  const suffix = `-${existingCount + 1}`;
  return `${base.slice(0, K8S_DNS_LABEL_MAX_LENGTH - suffix.length).replace(/-+$/g, "")}${suffix}`;
}

export function InstantiateAgentSheet({
  agent,
  existingInstances,
  onOpenChange,
  open,
}: {
  agent: AgentGardenEntry | undefined;
  existingInstances: readonly AgentGardenRuntimeInstance[];
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const projectId = useCurrentProjectId();
  const scope = useProjectQueryScope();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const versionBundle = agent?.distribution?.type === "VERSION_BUNDLE"
    ? agent.distribution
    : null;
  const multiInstance = agent?.source === "PROJECT_DEVELOPED";
  const blockingInstance = !multiInstance ? existingInstances[0] : undefined;

  const [name, setName] = useState("");
  const [versionId, setVersionId] = useState("");
  const [validationError, setValidationError] = useState("");

  useEffect(() => {
    if (!open || !agent) return;
    setName(defaultInstanceName(agent, existingInstances.length));
    setVersionId(
      agent.distribution?.type === "VERSION_BUNDLE"
        ? agent.distribution.defaultVersionId
        : "",
    );
    setValidationError("");
  }, [agent, existingInstances.length, open]);

  const instantiate = useMutation({
    mutationFn: (payload: { id: string; versionId?: string; name?: string }) =>
      api.instantiateGardenAgent(payload.id, {
        ...(payload.versionId ? { versionId: payload.versionId } : {}),
        ...(payload.name ? { name: payload.name } : {}),
      }),
    onSuccess: async (created) => {
      await Promise.all(
        ["agent-garden", "agents", "runtime-inventory"].map((key) =>
          queryClient.invalidateQueries({ queryKey: scope.key(key) }),
        ),
      );
      onOpenChange(false);
      await navigate({
        to: "/$projectId/instances/$instanceId",
        params: { projectId, instanceId: created.id },
      });
    },
  });

  useEffect(() => {
    if (!open) instantiate.reset();
    // Reset stale server error when reopening for another Agent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, agent?.id]);

  const isKubernetesRuntime = Boolean(
    agent && (
      agent.source === "PROJECT_DEVELOPED"
      || agent.configuration.onboardingSource === "CONTAINER_IMAGE"
    ),
  );
  const selectedVersion = useMemo(
    () => versionBundle?.versions.find((v) => v.id === (versionId || versionBundle.defaultVersionId)),
    [versionBundle, versionId],
  );

  const handleConfirm = () => {
    if (!agent || blockingInstance) return;
    const parsed = instanceNameSchema.safeParse(name);
    if (!parsed.success) {
      setValidationError(
        parsed.error.issues[0]?.message
          ?? "Use 2-63 lowercase letters, numbers, and hyphens.",
      );
      return;
    }
    setValidationError("");
    instantiate.mutate({
      id: agent.id,
      name: parsed.data,
      ...(versionBundle
        ? { versionId: versionId || versionBundle.defaultVersionId }
        : {}),
    });
  };

  if (!agent) return null;

  const runtimeFacts = [
    {
      label: "Runtime",
      value: isKubernetesRuntime ? "Kubernetes Deployment" : "External A2A Bridge",
    },
    ...(isKubernetesRuntime && agent.configuration.imageReference
      ? [{ label: "Image", value: <span className="font-mono text-xs break-all">{agent.configuration.imageReference}</span> }]
      : []),
    ...(selectedVersion
      ? [{ label: "Version", value: `v${selectedVersion.versionNumber}` }]
      : []),
    ...(!isKubernetesRuntime && agent.endpoint
      ? [{ label: "Endpoint", value: <span className="font-mono text-xs break-all">{agent.endpoint}</span> }]
      : []),
    {
      label: "Protocol",
      value: agent.a2a
        ? `A2A ${agent.a2a.version}${agent.a2a.binding ? ` · ${agent.a2a.binding}` : ""}`
        : "A2A 1.0",
    },
    {
      label: "Visibility",
      value: "Project A2A Registry",
    },
  ];

  const errorMessage = validationError
    || (instantiate.error instanceof Error ? instantiate.error.message : "");

  return (
    <EntitySheet
      open={open}
      onOpenChange={onOpenChange}
      pending={instantiate.isPending}
      width="md"
      title={
        <span className="inline-flex items-center gap-2.5">
          <AgentGardenIcon
            type={agent.integrationType}
            catalogIcon={agent.configuration.icon}
            className="size-7 shrink-0"
          />
          <span>Create Instance</span>
        </span>
      }
      description={`${agent.name} · ${agent.platformLabel}`}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={instantiate.isPending}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          {blockingInstance ? (
            <Button asChild>
              <Link
                to="/$projectId/instances/$instanceId"
                params={{ projectId, instanceId: blockingInstance.id }}
                onClick={() => onOpenChange(false)}
              >
                <Boxes /> Open existing Instance
              </Link>
            </Button>
          ) : (
            <Button
              type="button"
              variant="create"
              disabled={instantiate.isPending || agent.status !== "READY"}
              onClick={handleConfirm}
            >
              {instantiate.isPending ? <Spinner /> : null}
              {instantiate.isPending ? "Creating…" : "Create Instance"}
              {!instantiate.isPending ? <ArrowRight /> : null}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        {blockingInstance ? (
          <div className="flex items-start gap-3 border-l-2 border-primary bg-primary/5 px-4 py-3 text-sm">
            <Boxes className="mt-0.5 size-4 shrink-0 text-link" />
            <div className="min-w-0">
              <p className="font-medium text-foreground">
                Instance already active ({blockingInstance.name})
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Status: {blockingInstance.status}. Open the running instance or remove it from Agents before recreating.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="garden-instance-name">Instance name</Label>
              <Input
                id="garden-instance-name"
                value={name}
                disabled={instantiate.isPending}
                maxLength={K8S_DNS_LABEL_MAX_LENGTH}
                placeholder="e.g. git-activity-digest"
                className="font-mono text-sm"
                aria-invalid={Boolean(validationError)}
                onChange={(event) => {
                  setName(event.target.value);
                  if (validationError) setValidationError("");
                }}
              />
            </div>

            {versionBundle ? (
              <div className="space-y-1.5">
                <Label htmlFor="garden-instance-version">Version</Label>
                <Select
                  value={versionId || versionBundle.defaultVersionId}
                  onValueChange={setVersionId}
                  disabled={instantiate.isPending}
                >
                  <SelectTrigger id="garden-instance-version" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {versionBundle.versions.map((version) => (
                      <SelectItem key={version.id} value={version.id}>
                        v{version.versionNumber} · {version.instanceCount} active
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            <Server className="size-3.5" />
            Runtime &amp; Scope
          </div>
          <EntityDetailList items={runtimeFacts} />
          <p className="text-xs text-muted-foreground">
            {isKubernetesRuntime
              ? "Launches a Kubernetes Deployment in this Project namespace and registers it in the Project A2A Registry."
              : "Registers a proxy entry in the Project A2A Registry without launching a local Pod."}
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            <span className="inline-flex items-center gap-2">
              <Sparkles className="size-3.5" />
              Exposed A2A Skills
            </span>
            <span className="tabular-nums">{agent.skills.length}</span>
          </div>
          {agent.skills.length ? (
            <div className="divide-y rounded-md border">
              {agent.skills.map((skill) => (
                <div key={skill.id} className="px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground">{skill.name}</span>
                    {skill.tags[0] ? (
                      <Badge variant="secondary" className="text-[10px] font-normal">
                        {skill.tags[0]}
                      </Badge>
                    ) : null}
                  </div>
                  {skill.description ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">{skill.description}</p>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-md border px-3 py-2.5 text-xs text-muted-foreground">
              Exposes a single generic A2A task endpoint.
            </p>
          )}
        </div>

        {errorMessage ? (
          <p role="alert" className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-xs text-destructive">
            {errorMessage}
          </p>
        ) : null}
      </div>
    </EntitySheet>
  );
}
