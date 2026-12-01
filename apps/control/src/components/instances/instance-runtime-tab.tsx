import type { SupervisorAgentInstanceDetail } from "@tali/contracts";
import { Card, CardContent } from "@/components/ui/card";
import { AgentInstanceActivityTab } from "./agent-instance-activity-tab";
import { InstanceAuditorLogTab } from "./instance-auditor-log-tab";
import { formatUptime } from "./instance-detail-model";
import {
  CopyableValue,
  DefinitionList,
  DetailCardHeader,
  RelativeTime,
} from "./instance-detail-shared";

export function InstanceRuntimeTab({
  detail,
  includeSandboxAudit = true,
  lifecycleError,
  lifecycleLoading = false,
  onRetryLifecycle,
}: {
  detail: SupervisorAgentInstanceDetail;
  includeSandboxAudit?: boolean;
  lifecycleError?: Error;
  lifecycleLoading?: boolean;
  onRetryLifecycle?: () => void;
}) {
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
    ...(runtime.namespace
      ? [
          {
            label: "Namespace",
            value: <CopyableValue value={runtime.namespace} />,
          },
        ]
      : []),
    ...(runtime.workloadName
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
      label: "Phase",
      value: agent.runtimePhase ?? agent.status,
    },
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
      <Card>
        <DetailCardHeader title="Sandbox & Runtime" />
        <CardContent>
          <DefinitionList columns={2} items={runtimeFacts} />
        </CardContent>
      </Card>

      <InstanceAuditorLogTab
        agent={agent}
        embedded
        includeSandboxAudit={includeSandboxAudit}
      />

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
