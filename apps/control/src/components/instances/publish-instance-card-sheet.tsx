import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { Instance as Agent } from "@tali/contracts";
import { ArrowRight, Compass } from "lucide-react";
import { EntityDetailList, EntitySheet } from "@/components/shared/entity-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentProjectId } from "@/hooks/use-project";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";

export function PublishInstanceCardSheet({
  agent,
  onOpenChange,
  open,
}: {
  agent: Agent;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const projectId = useCurrentProjectId();
  const scope = useProjectQueryScope();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("SRE & Infrastructure");
  const [tags, setTags] = useState("");
  const [evalSuiteId, setEvalSuiteId] = useState("");
  const [publishedId, setPublishedId] = useState<string | null>(null);

  const evalSuitesQuery = useQuery({
    queryKey: ["developer-eval-datasets", projectId],
    enabled: open,
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/projects/${encodeURIComponent(projectId)}/evaluations/datasets`,
        { credentials: "include" },
      );
      if (!res.ok) return { datasets: [] };
      return (await res.json()) as {
        datasets: Array<{ id: string; name: string; latestRun: { passRate: number } | null }>;
      };
    },
  });

  useEffect(() => {
    if (!open) return;
    setPublishedId(null);
    setName(
      agent.name
        .split(/[-_]+/)
        .filter(Boolean)
        .map((p) => (p.toLowerCase() === "k8s" ? "K8s" : p.toLowerCase() === "sre" ? "SRE" : p.charAt(0).toUpperCase() + p.slice(1)))
        .join(" "),
    );
    setDescription(
      agent.description?.trim() ||
        `Developer-published ${agent.agentPlatform} Agent configured with bound skills, MCP tools, and policies.`,
    );
    setCategory(
      /k8s|sre|infra|ops/i.test(`${agent.name} ${agent.description ?? ""}`)
        ? "SRE & Infrastructure"
        : "Developer Tools",
    );
    setTags(
      [agent.agentPlatform, agent.servingMode, ...(agent.skillIds ?? []).slice(0, 3)].join(", "),
    );
  }, [agent, open]);

  const publish = useMutation({
    mutationFn: async () => {
      const res = await fetch(
        `/api/v1/projects/${encodeURIComponent(projectId)}/agent-garden/publish-instance`,
        {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            instanceId: agent.id,
            name: name.trim(),
            description: description.trim(),
            category: category.trim() || "Developer Tools",
            tags: tags
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean),
            evaluationSuiteId: evalSuiteId || null,
          }),
        },
      );
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        let msg = `Publish failed (${res.status}).`;
        try {
          const parsed = JSON.parse(text) as { detail?: string; error?: string };
          msg = parsed.detail || parsed.error || msg;
        } catch {
          if (text.trim()) msg = text.slice(0, 200);
        }
        throw new Error(msg);
      }
      return (await res.json()) as { id: string; name: string };
    },
    onSuccess: (created) => {
      setPublishedId(created.id);
      void queryClient.invalidateQueries({ queryKey: scope.key("agent-garden") });
    },
  });

  return (
    <EntitySheet
      open={open}
      onOpenChange={(next) => {
        if (!next) publish.reset();
        onOpenChange(next);
      }}
      pending={publish.isPending}
      width="lg"
      eyebrow="Agent Garden"
      title="Publish Agent Card"
      description="Publish this Instance's platform, Persona, skills, MCP servers, and Access Policies as a reusable Agent Card in Agent Garden."
      footer={
        publishedId ? (
          <>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <Button asChild>
              <Link to="/$projectId/agent-garden" params={{ projectId }}>
                <Compass /> View in Agent Garden <ArrowRight />
              </Link>
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={publish.isPending}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="publish-instance-card-form"
              disabled={!name.trim() || description.trim().length < 10 || publish.isPending}
            >
              {publish.isPending ? "Publishing…" : "Publish Agent Card"}
            </Button>
          </>
        )
      }
    >
      {publishedId ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-foreground">
            <strong>{name}</strong> is now live in Agent Garden. Developers and Project members can inspect its A2A Agent Card and create governed Instances directly from it.
          </div>
          <EntityDetailList
            items={[
              { label: "Card ID", value: publishedId, mono: true },
              { label: "Platform", value: agent.agentPlatform, mono: true },
              { label: "Serving mode", value: agent.servingMode, mono: true },
              { label: "Bound skills", value: `${agent.skillIds?.length ?? 0}`, mono: true },
              { label: "Bound MCP", value: `${agent.mcpServerIds?.length ?? 0}`, mono: true },
            ]}
          />
        </div>
      ) : (
        <form
          id="publish-instance-card-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            publish.mutate();
          }}
        >
          <EntityDetailList
            items={[
              { label: "Source Instance", value: agent.name, mono: true },
              { label: "Platform & Mode", value: `${agent.agentPlatform} · ${agent.servingMode}`, mono: true },
              { label: "Bundled capabilities", value: `${agent.skillIds?.length ?? 0} skills · ${agent.mcpServerIds?.length ?? 0} MCP · ${agent.accessPolicyIds?.length ?? 0} policy`, mono: true },
            ]}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="publish-card-name">Agent Card name</Label>
              <Input
                id="publish-card-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="publish-card-category">Category</Label>
              <Input
                id="publish-card-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="publish-card-desc">Description</Label>
            <Textarea
              id="publish-card-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="publish-card-tags">Tags (comma-separated)</Label>
              <Input
                id="publish-card-tags"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="publish-card-eval">Linked Evaluation Suite (optional)</Label>
              <select
                id="publish-card-eval"
                value={evalSuiteId}
                onChange={(e) => setEvalSuiteId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
              >
                <option value="">None</option>
                {(evalSuitesQuery.data?.datasets ?? []).map((ds) => (
                  <option key={ds.id} value={ds.id}>
                    {ds.name}
                    {ds.latestRun ? ` (${Math.round(ds.latestRun.passRate * 100)}%)` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {publish.error instanceof Error ? (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {publish.error.message}
            </p>
          ) : null}
        </form>
      )}
    </EntitySheet>
  );
}
