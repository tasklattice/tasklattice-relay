import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { McpServerDefinition } from "@tali/contracts";
import {
  Braces,
  Container,
  RefreshCw,
  RotateCcw,
  TerminalSquare,
  UploadCloud,
} from "lucide-react";
import { CopyButton } from "@/components/shared/copy-button";
import { EntityDetailList } from "@/components/shared/entity-sheet";
import {
  PodLogViewer,
  type PodLogConnectionState,
} from "@/components/shared/pod-log-viewer";
import { StatusDot } from "@/components/shared/status-dot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";

export type SelfHostedMcpTab = "workload" | "logs" | "tools";

function phaseTone(phase: string | undefined): "success" | "warning" | "danger" | "neutral" {
  switch (phase) {
    case "RUNNING":
      return "success";
    case "PROVISIONING":
      return "warning";
    case "DEGRADED":
    case "FAILED":
      return "danger";
    default:
      return "neutral";
  }
}

function MonoValue({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-muted-foreground">Pending</span>;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      <span className="truncate">{value}</span>
      <CopyButton text={value} label={`Copy ${value}`} />
    </span>
  );
}

export function SelfHostedMcpRuntimePanel({
  activeTab,
  onTabChange,
  server,
  toolsSection,
  accessControlSection,
}: {
  activeTab: SelfHostedMcpTab;
  onTabChange: (tab: SelfHostedMcpTab) => void;
  server: McpServerDefinition;
  toolsSection: ReactNode;
  accessControlSection: ReactNode;
}) {
  const scope = useProjectQueryScope();
  const queryClient = useQueryClient();
  const [tailLines, setTailLines] = useState(500);
  const [previous, setPrevious] = useState(false);

  const runtime = useQuery({
    queryKey: scope.key("self-hosted-mcp-runtime", server.id),
    queryFn: () => api.getSelfHostedMcpRuntime(server.id),
    refetchInterval: (query) => {
      const phase = query.state.data?.phase ?? server.selfHosted?.phase;
      return phase === "PROVISIONING" || phase === "DEGRADED" ? 3_000 : 15_000;
    },
  });

  const logs = useQuery({
    queryKey: scope.key("self-hosted-mcp-logs", server.id, tailLines, previous),
    queryFn: () => api.getSelfHostedMcpLogs(server.id, { tailLines, previous }),
    enabled: activeTab === "logs",
    refetchInterval: activeTab === "logs" ? 3_000 : false,
  });

  const livePhase = runtime.data?.phase ?? server.selfHosted?.phase ?? "PROVISIONING";

  useEffect(() => {
    if (runtime.data?.phase === "RUNNING" && server.selfHosted?.phase !== "RUNNING") {
      void queryClient.invalidateQueries({ queryKey: scope.key("resource-catalog") });
    }
  }, [runtime.data?.phase, server.selfHosted?.phase, queryClient, scope]);

  const restart = useMutation({
    mutationFn: () => api.restartSelfHostedMcp(server.id),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: scope.key("resource-catalog") }),
        queryClient.invalidateQueries({ queryKey: scope.key("self-hosted-mcp-runtime", server.id) }),
      ]);
    },
  });

  const redeploy = useMutation({
    mutationFn: () => api.redeploySelfHostedMcp(server.id),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: scope.key("resource-catalog") }),
        queryClient.invalidateQueries({ queryKey: scope.key("self-hosted-mcp-runtime", server.id) }),
      ]);
    },
  });

  const readyReplicas = runtime.data?.readyReplicas ?? server.selfHosted?.readyReplicas ?? 0;
  const desiredReplicas = runtime.data?.desiredReplicas ?? server.selfHosted?.desiredReplicas ?? 1;
  const restarts = runtime.data?.restarts ?? 0;
  const podName = runtime.data?.podName ?? server.selfHosted?.podName ?? null;
  const namespace = runtime.data?.namespace ?? server.selfHosted?.namespace ?? null;
  const deploymentName = runtime.data?.deploymentName ?? server.selfHosted?.deploymentName ?? null;
  const serviceName = runtime.data?.serviceName ?? server.selfHosted?.serviceName ?? null;
  const activeImage = runtime.data?.image ?? server.selfHosted?.image ?? null;
  const actionError = restart.error ?? redeploy.error ?? runtime.error;
  const diagnosticMessage = runtime.data?.message ?? server.selfHosted?.lastError ?? null;

  const logState: PodLogConnectionState = logs.isPending
    ? "connecting"
    : logs.error
      ? "error"
      : podName
        ? "connected"
        : "closed";

  const logStatusMessage = logs.error
    ? logs.error.message
    : !podName
      ? "Waiting for Pod to schedule…"
      : logs.data?.lines.length
        ? `${logs.data.lines.length} lines · polling every 3s`
        : livePhase === "DEGRADED" && diagnosticMessage
          ? diagnosticMessage
          : "Container running · no log output yet";

  return (
    <div className="space-y-4">
      {/* Compact Pod Operations Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/20 px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <StatusDot label={livePhase} tone={phaseTone(livePhase)} />
          <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
            {readyReplicas}/{desiredReplicas} ready
          </Badge>
          {restarts > 0 ? (
            <Badge variant="secondary" className="font-mono text-[11px] tabular-nums">
              {restarts} restarts
            </Badge>
          ) : null}
          {podName ? (
            <span className="inline-flex min-w-0 items-center gap-1 font-mono text-xs text-muted-foreground">
              <span className="truncate">{podName}</span>
              <CopyButton text={podName} label="Copy Pod name" />
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={restart.isPending || redeploy.isPending}
            onClick={() => restart.mutate()}
          >
            <RotateCcw className="size-3.5" />
            {restart.isPending ? "Restarting…" : "Restart Pod"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={restart.isPending || redeploy.isPending}
            onClick={() => redeploy.mutate()}
          >
            <UploadCloud className="size-3.5" />
            {redeploy.isPending ? "Redeploying…" : "Redeploy"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Refresh Pod status"
            onClick={() => {
              void runtime.refetch();
              if (activeTab === "logs") void logs.refetch();
            }}
          >
            <RefreshCw className="size-3.5" />
          </Button>
        </div>
      </div>

      {actionError ? (
        <p role="alert" className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {actionError.message}
        </p>
      ) : null}

      {diagnosticMessage ? (
        <p role="status" className="border-l-2 border-amber-500 bg-amber-500/5 px-3 py-2 text-xs text-foreground">
          {diagnosticMessage}
        </p>
      ) : null}

      <Tabs value={activeTab} onValueChange={(value) => onTabChange(value as SelfHostedMcpTab)}>
        <TabsList variant="line" className="w-full justify-start">
          <TabsTrigger value="workload">
            <Container className="size-3.5" />
            Workload
          </TabsTrigger>
          <TabsTrigger value="logs">
            <TerminalSquare className="size-3.5" />
            Pod Logs
          </TabsTrigger>
          <TabsTrigger value="tools">
            <Braces className="size-3.5" />
            Tools
            <Badge variant="secondary" className="ml-1 h-4 px-1.5 font-mono text-[10px] tabular-nums">
              {server.tools.length}
            </Badge>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="workload" className="space-y-5 pt-4">
          <div className="grid grid-cols-4 divide-x rounded-lg border bg-card">
            <div className="px-3.5 py-3">
              <p className="text-[11px] text-muted-foreground">Pod Phase</p>
              <p className="mt-1 text-sm font-semibold">{runtime.data?.podPhase ?? livePhase}</p>
            </div>
            <div className="px-3.5 py-3">
              <p className="text-[11px] text-muted-foreground">Ready Replicas</p>
              <p className="mt-1 font-mono text-sm font-semibold tabular-nums">
                {readyReplicas} / {desiredReplicas}
              </p>
            </div>
            <div className="px-3.5 py-3">
              <p className="text-[11px] text-muted-foreground">Restarts</p>
              <p className="mt-1 font-mono text-sm font-semibold tabular-nums">{restarts}</p>
            </div>
            <div className="px-3.5 py-3">
              <p className="text-[11px] text-muted-foreground">MCP Health</p>
              <p className="mt-1 text-sm font-semibold">{server.status}</p>
            </div>
          </div>

          <EntityDetailList
            items={[
              { label: "Namespace", value: <MonoValue value={namespace} />, mono: true },
              { label: "Deployment", value: <MonoValue value={deploymentName} />, mono: true },
              { label: "Service", value: <MonoValue value={serviceName} />, mono: true },
              { label: "Pod", value: <MonoValue value={podName} />, mono: true },
              { label: "Image", value: <MonoValue value={activeImage} />, mono: true },
              { label: "Endpoint", value: <MonoValue value={server.endpoint} />, mono: true },
              { label: "Mode", value: server.selfHosted?.readOnly ? "Read-only" : "Read / Write" },
              { label: "Authentication", value: server.authType === "none" ? "None (cluster-internal)" : `${server.authType} (managed Secret)` },
            ]}
          />

          {server.lastDiscoveryError ? (
            <p role="alert" className="border-l-2 border-amber-500 bg-amber-500/5 p-3 text-xs leading-5">
              <strong className="block font-semibold text-warning">Tool discovery issue</strong>
              <span className="mt-1 block text-muted-foreground">{server.lastDiscoveryError}</span>
            </p>
          ) : null}

          {accessControlSection}
        </TabsContent>

        <TabsContent value="logs" className="pt-4">
          <PodLogViewer
            container="mcp"
            containers={["mcp"]}
            lines={logs.data?.lines ?? []}
            onPreviousChange={setPrevious}
            onReconnect={() => void logs.refetch()}
            onTailLinesChange={setTailLines}
            podName={podName ?? deploymentName ?? server.name}
            previous={previous}
            state={logState}
            statusMessage={logStatusMessage}
            tailLines={tailLines}
          />
        </TabsContent>

        <TabsContent value="tools" className="pt-4">
          {toolsSection}
        </TabsContent>
      </Tabs>
    </div>
  );
}
