import type {
  AccessPolicy,
  Instance as Agent,
  McpServerDefinition,
} from "@tali/contracts";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";

type EffectiveTool = {
  decision: "ALLOW" | "DENY";
  policies: string[];
  server: McpServerDefinition;
  toolName: string;
};

export function effectiveTools(
  accessPolicyIds: readonly string[],
  policies: AccessPolicy[],
  servers: McpServerDefinition[],
): EffectiveTool[] {
  const selectedPolicyIds = new Set(accessPolicyIds);
  const active = policies.filter(
    (policy) => policy.status === "ACTIVE" && selectedPolicyIds.has(policy.id),
  );
  return servers.flatMap((server) =>
    server.tools.map((tool) => {
      const applied = active.flatMap((policy) =>
        policy.serverRules
          .filter((rule) => rule.mcpServerId === server.id)
          .map((rule) => ({
            name: policy.name,
            decision:
              rule.tools.find((item) => item.toolName === tool.name)
                ?.decision ?? "INHERIT",
            defaultDecision: rule.defaultDecision,
          })),
      );
      const decisions = applied.map((item) =>
        item.decision === "INHERIT" ? item.defaultDecision : item.decision,
      );
      const ceilingAllows =
        !server.allowedTools.length || server.allowedTools.includes(tool.name);
      return {
        server,
        toolName: tool.name,
        decision:
          ceilingAllows &&
          decisions.includes("ALLOW") &&
          !decisions.includes("DENY")
            ? ("ALLOW" as const)
            : ("DENY" as const),
        policies: applied.map((item) => item.name),
      };
    }),
  );
}

export function EffectiveMcpAccess({
  agent,
  defaultExpanded = false,
}: {
  agent: Agent;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const scope = useProjectQueryScope();
  const policies = useQuery({
    queryKey: scope.key("access-policies"),
    queryFn: api.listAccessPolicies,
  });
  const catalog = useQuery({
    queryKey: scope.key("resource-catalog"),
    queryFn: api.getResourceCatalog,
  });
  const selectedServers = (catalog.data?.mcpServers ?? []).filter((server) =>
    (agent.mcpServerIds ?? []).includes(server.id),
  );
  const bound = (policies.data ?? []).filter((policy) =>
    agent.accessPolicyIds.includes(policy.id),
  );
  const tools = effectiveTools(
    agent.accessPolicyIds,
    policies.data ?? [],
    selectedServers,
  );
  const activePolicyCount = bound.filter(
    (policy) => policy.status === "ACTIVE",
  ).length;
  const allowedCount = tools.filter((tool) => tool.decision === "ALLOW").length;

  return (
    <section
      aria-label="Effective MCP access"
      className="space-y-3 border-t pt-3"
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-4 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="flex items-center gap-1.5 text-xs font-medium">
          {expanded ? (
            <ChevronDown className="size-3.5 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 text-muted-foreground" />
          )}
          Effective tool access
        </span>
        {!policies.isLoading &&
        !catalog.isLoading &&
        !policies.isError &&
        !catalog.isError ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {activePolicyCount} active{" "}
            {activePolicyCount === 1 ? "policy" : "policies"} · {allowedCount}{" "}
            allowed tools
          </span>
        ) : null}
      </button>
      {expanded ? (
        policies.isError || catalog.isError ? (
          <div
            className="border-l-2 border-destructive bg-destructive/5 p-4 text-sm text-destructive"
            role="alert"
          >
            <p>{policies.error?.message ?? catalog.error?.message}</p>
            <Button
              className="mt-3"
              size="sm"
              variant="outline"
              onClick={() =>
                void Promise.all([policies.refetch(), catalog.refetch()])
              }
            >
              Try again
            </Button>
          </div>
        ) : policies.isLoading || catalog.isLoading ? (
          <p className="text-xs text-muted-foreground">
            Calculating effective access…
          </p>
        ) : !tools.length ? (
          selectedServers.length ? (
            <p className="text-xs text-muted-foreground">
              No tools discovered from the attached MCP Servers.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              No MCP Servers attached.
            </p>
          )
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <table
              aria-label="Effective MCP tool permissions"
              className="w-full min-w-[680px] text-left text-sm"
            >
              <thead className="border-b bg-muted/35 text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">MCP server</th>
                  <th className="px-4 py-3 font-medium">Tool</th>
                  <th className="px-4 py-3 font-medium">Decision</th>
                  <th className="px-4 py-3 font-medium">Policy source</th>
                  <th className="px-4 py-3 font-medium">Enforced by</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {tools.map((tool) => (
                  <tr key={`${tool.server.id}:${tool.toolName}`}>
                    <td className="px-4 py-3.5 font-medium">
                      {tool.server.name}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs">
                      {tool.toolName}
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge
                        variant={
                          tool.decision === "ALLOW" ? "secondary" : "outline"
                        }
                      >
                        {tool.decision}
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-muted-foreground">
                      {tool.policies.join(", ") || "No active policy"}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      Relay MCP Gateway
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}
    </section>
  );
}
