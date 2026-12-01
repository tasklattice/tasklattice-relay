import type { SupervisorAgentInstanceDetail } from "@tali/contracts";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { useCurrentProjectId } from "@/hooks/use-project";
import { AgentInstanceActivityTab } from "./agent-instance-activity-tab";
import { formatUptime } from "./instance-detail-model";
import {
  CopyableValue,
  DefinitionList,
  DetailCardHeader,
  RelativeTime,
} from "./instance-detail-shared";

function servingModeLabel(mode?: string): string {
  if (mode === "service") return "Service (A2A / HTTP)";
  if (mode === "hybrid") return "Hybrid (API + TUI)";
  return "Interactive";
}

function endpointSummary(agent: SupervisorAgentInstanceDetail["instance"]): string {
  if (!agent.httpEndpoint) return "Terminal only";
  const label =
    agent.httpEndpoint.kind === "codex-app-server"
      ? "Codex App-Server"
      : agent.httpEndpoint.kind === "openclaw-webui"
        ? "OpenClaw Web UI"
        : "Hermes Dashboard";
  return agent.httpEndpoint.status === "READY"
    ? `${label} · Ready`
    : `${label} · Unavailable`;
}

export function InstanceRuntimeTab({
  canViewLogs = true,
  detail,
  lifecycleError,
  lifecycleLoading = false,
  onRetryLifecycle,
}: {
  canViewLogs?: boolean;
  detail: SupervisorAgentInstanceDetail;
  lifecycleError?: Error;
  lifecycleLoading?: boolean;
  onRetryLifecycle?: () => void;
}) {
  const projectId = useCurrentProjectId();
  const agent = detail.instance;
  const runtime = detail.runtimeView;
  const uptime = formatUptime(agent);

  const runtimeFacts = [
    {
      label: "Runtime",
      value: runtime.type === "OPENSHELL" ? "OpenShell Sandbox" : runtime.type,
    },
    {
      label: "Sandbox",
      value: <CopyableValue value={agent.sandboxName} />,
    },
    {
      label: "Serving mode",
      value: servingModeLabel(agent.servingMode),
    },
    {
      label: "Phase",
      value: agent.runtimePhase ?? agent.status,
    },
    {
      label: "Egress policy",
      value: <span className="font-mono text-xs">{agent.policyId}</span>,
    },
    {
      label: "Endpoint",
      value: endpointSummary(agent),
    },
    ...(runtime.namespace
      ? [
          {
            label: "Namespace",
            value: <CopyableValue value={runtime.namespace} />,
          },
        ]
      : []),
    ...(runtime.workloadName && runtime.workloadName !== agent.sandboxName
      ? [
          {
            label: "Workload",
            value: <CopyableValue value={runtime.workloadName} />,
          },
        ]
      : []),
    ...(runtime.podName
      ? [
          {
            label: "Pod",
            value: <CopyableValue value={runtime.podName} />,
          },
        ]
      : []),
    ...(runtime.imageReference
      ? [
          {
            label: "Image",
            value: <CopyableValue value={runtime.imageReference} />,
          },
        ]
      : []),
    {
      label: "Uptime",
      value:
        uptime !== "—" ? (
          uptime
        ) : (
          <RelativeTime value={agent.updatedAt} />
        ),
    },
  ];

  return (
    <div role="tabpanel" aria-label="Runtime" className="space-y-5 pt-5">
      {agent.error ? (
        <div
          role="alert"
          className="border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {agent.error}
        </div>
      ) : null}

      <Card>
        <DetailCardHeader
          title="Sandbox & Runtime"
          action={
            canViewLogs ? (
              <Link
                to="/$projectId/instances/$instanceId"
                params={{ projectId, instanceId: agent.id }}
                search={{ tab: "logs" }}
                className="inline-flex items-center gap-1 text-xs font-medium text-link hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                Open logs
                <ArrowRight className="size-3.5" />
              </Link>
            ) : undefined
          }
        />
        <CardContent>
          <DefinitionList columns={2} items={runtimeFacts} />
        </CardContent>
      </Card>

      <AgentInstanceActivityTab
        detail={detail}
        embedded
        loading={lifecycleLoading}
        {...(lifecycleError ? { error: lifecycleError } : {})}
        {...(onRetryLifecycle ? { onRetry: onRetryLifecycle } : {})}
      />
    </div>
  );
}
