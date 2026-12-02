import { useState, type ReactNode } from "react";
import {
  Check,
  CircleDollarSign,
  Code2,
  Copy,
  Cpu,
  FileCode2,
  Layers,
  LayoutGrid,
  Pencil,
  Route,
  ShieldCheck,
} from "lucide-react";
import { AccountAvatar } from "@/components/account/account-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  parseAgentManifestYaml,
  type AgentManifestDraft,
  type AgentManifestLookup,
} from "./agent-manifest-yaml";

export interface AgentReviewSummary {
  agentName: string;
  personaId: string;
  personaName: string;
  systemPromptStatus: string;
  harnessName: string;
  servingModeLabel: string;
  memoryLabel: string;
  runtimePolicyName: string;
  accessPolicyNames: string[];
  modelRoutingName: string;
  budgetSummary: string;
  skillNames: string[];
  mcpServerNames: string[];
  vectorDatabaseNames: string[];
}

export function AgentReviewPanel({
  manifestYaml,
  onEditStep,
  onOpenImportYaml,
  summary,
  warnings,
}: {
  manifestYaml: string;
  onEditStep: (stepIndex: number) => void;
  onOpenImportYaml: () => void;
  summary: AgentReviewSummary;
  warnings?: ReactNode;
}) {
  const [view, setView] = useState<"structured" | "yaml">("structured");
  const [copied, setCopied] = useState(false);

  const handleCopyYaml = async () => {
    await navigator.clipboard.writeText(manifestYaml);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/20 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <AccountAvatar
            identity={{ id: summary.personaId || summary.agentName, name: summary.agentName }}
            className="size-10 shrink-0"
          />
          <div className="min-w-0">
            <code className="block truncate font-mono text-sm font-semibold text-foreground">
              {summary.agentName}
            </code>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-normal">
                {summary.harnessName}
              </Badge>
              <Badge variant="outline" className="h-5 px-1.5 text-[11px] font-normal">
                {summary.personaName}
              </Badge>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Review view mode"
            className="inline-flex rounded-md border bg-background p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === "structured"}
              onClick={() => setView("structured")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors",
                view === "structured"
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <LayoutGrid className="size-3.5" />
              Structured
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "yaml"}
              onClick={() => setView("yaml")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors",
                view === "yaml"
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Code2 className="size-3.5" />
              YAML
            </button>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() => void handleCopyYaml()}
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : "Copy YAML"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={onOpenImportYaml}
          >
            <FileCode2 className="size-3.5" />
            Paste YAML
          </Button>
        </div>
      </div>

      {warnings}

      {view === "structured" ? (
        <div className="grid gap-4 md:grid-cols-2">
          <ReviewCard
            icon={<Layers className="size-4 text-muted-foreground" />}
            title="Persona & Capabilities"
            onEdit={() => onEditStep(0)}
          >
            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-muted-foreground">Persona</dt>
                <dd className="mt-0.5 font-mono font-medium text-foreground">{summary.personaName}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">System Prompt</dt>
                <dd className="mt-0.5 font-medium text-foreground">{summary.systemPromptStatus}</dd>
              </div>
            </dl>
            <div className="space-y-2 border-t pt-3">
              <CapabilityRow label="Skills" items={summary.skillNames} />
              <CapabilityRow label="MCP Servers" items={summary.mcpServerNames} />
              <CapabilityRow label="Vector DBs" items={summary.vectorDatabaseNames} />
            </div>
          </ReviewCard>

          <ReviewCard
            icon={<Cpu className="size-4 text-muted-foreground" />}
            title="Harness & Memory"
            onEdit={() => onEditStep(1)}
          >
            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Harness</dt>
                <dd className="font-medium text-foreground">{summary.harnessName}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Mode</dt>
                <dd className="font-medium text-foreground">{summary.servingModeLabel}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Memory</dt>
                <dd className="truncate font-medium text-foreground">{summary.memoryLabel}</dd>
              </div>
            </dl>
          </ReviewCard>

          <ReviewCard
            icon={<ShieldCheck className="size-4 text-muted-foreground" />}
            title="Security Boundaries"
            onEdit={() => onEditStep(2)}
          >
            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Runtime Policy</dt>
                <dd className="font-mono font-medium text-foreground">{summary.runtimePolicyName}</dd>
              </div>
              <div className="space-y-1.5">
                <dt className="text-muted-foreground">Access Policies</dt>
                <dd className="flex flex-wrap gap-1.5">
                  {summary.accessPolicyNames.length ? (
                    summary.accessPolicyNames.map((name) => (
                      <Badge key={name} variant="secondary" className="h-5 px-2 text-[11px] font-normal">
                        {name}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-muted-foreground">None</span>
                  )}
                </dd>
              </div>
            </dl>
          </ReviewCard>

          <ReviewCard
            icon={<CircleDollarSign className="size-4 text-emerald-600 dark:text-emerald-400" />}
            title="Model & Budget"
            onEdit={() => onEditStep(3)}
          >
            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Route className="size-3.5 text-sky-600 dark:text-sky-400" />
                  Model Routing
                </dt>
                <dd className="font-mono font-medium text-foreground">{summary.modelRoutingName}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <CircleDollarSign className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                  Budget &amp; Quotas
                </dt>
                <dd className="font-mono font-medium text-foreground">{summary.budgetSummary}</dd>
              </div>
            </dl>
          </ReviewCard>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          <div className="flex items-center justify-between border-b bg-muted/25 px-3.5 py-2 text-xs">
            <span className="font-mono text-muted-foreground">agent-manifest.yaml</span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {manifestYaml.split("\n").length} lines
            </span>
          </div>
          <div className="max-h-[26rem] overflow-auto p-3 font-mono text-xs leading-5">
            {manifestYaml.split("\n").map((line, idx) => (
              <div key={idx} className="flex gap-3">
                <span className="w-7 shrink-0 select-none text-right text-muted-foreground/50">
                  {idx + 1}
                </span>
                <span className="whitespace-pre">{highlightYamlLine(line)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ReviewCard({
  children,
  icon,
  onEdit,
  title,
}: {
  children: ReactNode;
  icon: ReactNode;
  onEdit: () => void;
  title: string;
}) {
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between gap-2 border-b pb-2.5">
        <h3 className="flex items-center gap-2 text-xs font-semibold text-foreground">
          {icon}
          {title}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground"
          onClick={onEdit}
        >
          <Pencil className="size-3" />
          Edit
        </Button>
      </div>
      {children}
    </section>
  );
}

function CapabilityRow({ label, items }: { label: string; items: readonly string[] }) {
  return (
    <div className="flex items-start justify-between gap-2 text-xs">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <div className="flex flex-wrap justify-end gap-1">
        {items.length ? (
          items.map((item) => (
            <Badge key={item} variant="secondary" className="h-5 px-1.5 text-[10px] font-normal">
              {item}
            </Badge>
          ))
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </div>
    </div>
  );
}

function highlightYamlLine(line: string): ReactNode {
  if (!line.trim()) return " ";
  if (line.trimStart().startsWith("#")) {
    return <span className="text-muted-foreground">{line}</span>;
  }
  const keyMatch = /^(\s*-?\s*)([A-Za-z0-9_.-]+)(:)(.*)$/.exec(line);
  if (keyMatch) {
    const [, prefix, key, colon, rest] = keyMatch;
    return (
      <>
        <span>{prefix}</span>
        <span className="text-sky-700 dark:text-sky-300">{key}</span>
        <span className="text-muted-foreground">{colon}</span>
        {highlightYamlScalar(rest ?? "")}
      </>
    );
  }
  const listMatch = /^(\s*-\s+)(.+)$/.exec(line);
  if (listMatch) {
    const [, prefix, val] = listMatch;
    return (
      <>
        <span className="text-muted-foreground">{prefix}</span>
        <span className="text-emerald-700 dark:text-emerald-300">{val}</span>
      </>
    );
  }
  return <span className="text-foreground">{line}</span>;
}

function highlightYamlScalar(rest: string): ReactNode {
  const trimmed = rest.trim();
  if (!trimmed) return rest;
  if (/^(true|false|null|~|-?\d+(\.\d+)?)$/.test(trimmed)) {
    return <span className="text-amber-700 dark:text-amber-300">{rest}</span>;
  }
  return <span className="text-emerald-700 dark:text-emerald-300">{rest}</span>;
}

const SAMPLE_AGENT_YAML = `apiVersion: tali.tasklattice.io/v1alpha1
kind: Agent
spec:
  persona: devops-engineer
  harness:
    platform: hermes
    servingMode: interactive
    memory: native
  capabilities:
    skills:
      - incident-triage
      - kubernetes-expert
    mcpServers: []
    vectorDatabases: []
  security:
    runtimePolicy: managed-runtime
  budget:
    preset: standard
    windowBudgetUsd: 20
    windowDuration: 5h
    totalBudgetUsd: 150
    rpmLimit: 120`;

export function AgentYamlImportSheet({
  initialYaml,
  lookup,
  onApply,
  onOpenChange,
  open,
}: {
  initialYaml?: string;
  lookup?: AgentManifestLookup;
  onApply: (patch: Partial<AgentManifestDraft>) => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const [text, setText] = useState(initialYaml ?? "");
  const [error, setError] = useState("");

  const handleApply = () => {
    const result = parseAgentManifestYaml(text, lookup);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    onApply(result.patch);
    onOpenChange(false);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next && !text.trim() && initialYaml) {
          setText(initialYaml);
        }
        if (!next) setError("");
        onOpenChange(next);
      }}
    >
      <SheetContent side="right" className="w-[min(92vw,42rem)] sm:max-w-[42rem]">
        <SheetHeader className="border-b px-6 py-5 pr-14">
          <SheetTitle className="text-xl">Paste Agent YAML</SheetTitle>
          <SheetDescription>
            Paste a declarative <code>kind: Agent</code> YAML manifest to populate this creation flow.
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">Agent Manifest YAML</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 font-mono text-[11px] text-link"
              onClick={() => {
                setText(SAMPLE_AGENT_YAML);
                setError("");
              }}
            >
              Insert example YAML
            </Button>
          </div>
          <Textarea
            rows={18}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              if (error) setError("");
            }}
            placeholder={SAMPLE_AGENT_YAML}
            className="min-h-[22rem] resize-y font-mono text-xs leading-5"
          />
          {error ? (
            <p role="alert" className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <SheetFooter className="border-t px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <SheetClose asChild>
            <Button type="button" variant="outline">Cancel</Button>
          </SheetClose>
          <Button type="button" variant="create" onClick={handleApply}>
            Apply YAML
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
