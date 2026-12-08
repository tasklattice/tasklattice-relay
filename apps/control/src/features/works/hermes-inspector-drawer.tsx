import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Brain,
  CreditCard,
  Database,
  Download,
  FileText,
  Folder,
  FolderOpen,
  LoaderCircle,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { cn } from "@/lib/utils";
import {
  hermesFileDownloadUrl,
  requestPersonalHermes,
  type HermesFileEntry,
  type PersonalHermesMemorySnapshot,
  type PersonalHermesOverview,
} from "./personal-hermes-api";

export type HermesInspectorTab = "memory" | "files" | "usage";

function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return "0";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(Math.round(value));
}

export function HermesInspectorDrawer({
  projectId,
  userId,
  instanceId,
  conversationId,
  open,
  tab,
  onTabChange,
  onOpenChange,
  initialMemory,
  overview,
  onSelectPrompt,
  onAttachFile,
  onOpenBudget,
  onOpenFullFiles,
}: {
  projectId: string;
  userId: string;
  instanceId: string;
  conversationId: string | null;
  open: boolean;
  tab: HermesInspectorTab;
  onTabChange: (tab: HermesInspectorTab) => void;
  onOpenChange: (open: boolean) => void;
  initialMemory: PersonalHermesMemorySnapshot | undefined;
  overview: PersonalHermesOverview | undefined;
  onSelectPrompt: (prompt: string) => void;
  onAttachFile: (file: { name: string; path: string }) => void;
  onOpenBudget: () => void;
  onOpenFullFiles: () => void;
}) {
  const { t } = useTranslation("workPortal");
  const [searchInput, setSearchInput] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [filePath, setFilePath] = useState("/sandbox/workspace");

  const recall = useQuery({
    queryKey: ["personal-hermes-memory", projectId, userId, instanceId, submittedQuery],
    queryFn: ({ signal }) => {
      const qs = submittedQuery ? `?q=${encodeURIComponent(submittedQuery)}` : "";
      return requestPersonalHermes<PersonalHermesMemorySnapshot>(projectId, `/memory${qs}`, { signal });
    },
    enabled: open && tab === "memory",
    initialData: submittedQuery ? undefined : initialMemory,
  });

  const files = useQuery({
    queryKey: ["personal-hermes-files", projectId, filePath],
    queryFn: ({ signal }) =>
      requestPersonalHermes<{ path: string; entries: HermesFileEntry[] }>(
        projectId,
        `/files?path=${encodeURIComponent(filePath)}`,
        { signal },
      ),
    enabled: open && tab === "files",
  });

  const timeline = useQuery({
    queryKey: ["personal-hermes-timeline", projectId, conversationId],
    queryFn: ({ signal }) =>
      requestPersonalHermes<Record<string, unknown>>(
        projectId,
        `/conversations/${encodeURIComponent(conversationId!)}/timeline`,
        { signal },
      ),
    enabled: open && tab === "usage" && Boolean(conversationId),
  });

  if (!open) return null;

  const memoryData = recall.data ?? initialMemory;
  const isDurable = memoryData?.mode === "durable";

  function kindLabel(kind: "fact" | "experience" | "insight") {
    if (kind === "fact") return t("hermes.memoryFacts");
    if (kind === "experience") return t("hermes.memoryExperiences");
    return t("hermes.memoryObservations");
  }

  const tabs: Array<{ id: HermesInspectorTab; label: string; icon: typeof Database }> = [
    { id: "memory", label: "Memory", icon: Database },
    { id: "files", label: "Files", icon: FolderOpen },
    { id: "usage", label: "Usage", icon: Activity },
  ];

  const entries = [...(files.data?.entries ?? [])].sort((a, b) => {
    const aDir = Boolean(a.is_directory || a.is_dir || a.kind === "directory");
    const bDir = Boolean(b.is_directory || b.is_dir || b.kind === "directory");
    if (aDir !== bDir) return aDir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const timelineEvents = Array.isArray(timeline.data?.events)
    ? (timeline.data.events as Array<Record<string, unknown>>)
    : Array.isArray(timeline.data?.turns)
      ? (timeline.data.turns as Array<Record<string, unknown>>)
      : [];

  return (
    <aside className="hermes-memory-rail" aria-label="Workspace inspector">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
        <div className="inline-flex rounded-lg bg-muted/50 p-0.5 text-xs">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors",
                  active
                    ? "bg-background font-medium text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground hover:text-foreground"
          aria-label="Close inspector"
          onClick={() => onOpenChange(false)}
        >
          <X className="size-4" />
        </Button>
      </div>

      {/* TAB 1: MEMORY */}
      {tab === "memory" && (
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {!isDurable ? (
            <div className="rounded-lg border border-border bg-muted/30 p-3.5 text-xs leading-relaxed text-muted-foreground">
              {t("hermes.memoryNativeHint")}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-foreground">
                  {memoryData.memoryName ?? t("hermes.memoryDrawerTitle")}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-6 text-muted-foreground"
                  disabled={recall.isFetching}
                  aria-label="Refresh memory"
                  onClick={() => void recall.refetch()}
                >
                  <RefreshCw className={cn("size-3", recall.isFetching && "animate-spin")} />
                </Button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-md border border-border bg-muted/25 px-2.5 py-2">
                  <div className="text-[11px] text-muted-foreground">{t("hermes.memoryFacts")}</div>
                  <div className="text-sm font-semibold tabular-nums text-foreground">{memoryData.counts.facts}</div>
                </div>
                <div className="rounded-md border border-border bg-muted/25 px-2.5 py-2">
                  <div className="text-[11px] text-muted-foreground">{t("hermes.memoryExperiences")}</div>
                  <div className="text-sm font-semibold tabular-nums text-foreground">{memoryData.counts.experiences}</div>
                </div>
                <div className="rounded-md border border-border bg-muted/25 px-2.5 py-2">
                  <div className="text-[11px] text-muted-foreground">{t("hermes.memoryObservations")}</div>
                  <div className="text-sm font-semibold tabular-nums text-foreground">{memoryData.counts.insights}</div>
                </div>
              </div>

              <form
                className="flex gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  setSubmittedQuery(searchInput.trim());
                }}
              >
                <InputGroup className="h-8 flex-1 rounded-md">
                  <InputGroupAddon><Search className="size-3.5" aria-hidden="true" /></InputGroupAddon>
                  <InputGroupInput
                    value={searchInput}
                    onChange={(event) => {
                      setSearchInput(event.target.value);
                      if (!event.target.value.trim() && submittedQuery) setSubmittedQuery("");
                    }}
                    placeholder={t("hermes.memorySearchPlaceholder")}
                    aria-label={t("hermes.memorySearchPlaceholder")}
                    className="text-xs"
                  />
                </InputGroup>
                <Button type="submit" size="icon" variant="outline" className="size-8 shrink-0" disabled={recall.isFetching}>
                  {recall.isFetching ? <LoaderCircle className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
                </Button>
              </form>

              {memoryData.mentalModels.length > 0 && !submittedQuery && (
                <section className="space-y-2">
                  <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <Brain className="size-3.5 text-primary" aria-hidden="true" />
                    {t("hermes.memoryMentalModels")}
                  </h3>
                  <div className="space-y-2">
                    {memoryData.mentalModels.map((model) => (
                      <div key={model.id} className="group rounded-lg border border-border bg-background/60 p-3 transition-colors hover:border-primary/35">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">{model.name}</span>
                          <button
                            type="button"
                            title={t("hermes.memoryAsk")}
                            onClick={() => onSelectPrompt(model.sourceQuery || model.name)}
                            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary opacity-75 transition-opacity hover:bg-primary/10 group-hover:opacity-100"
                          >
                            <MessageSquarePlus className="size-3" />
                          </button>
                        </div>
                        {model.content && (
                          <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                            {model.content}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                  {submittedQuery ? `Matches for "${submittedQuery}"` : "Recent memories"}
                </h3>
                {memoryData.highlights.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                    {submittedQuery ? "No matching memories found." : t("hermes.memoryEmpty")}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {memoryData.highlights.map((item) => (
                      <div key={item.id} className="group rounded-lg border border-border bg-background/60 p-3 transition-colors hover:border-primary/35">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            {kindLabel(item.kind)}
                          </span>
                          <button
                            type="button"
                            title={t("hermes.memoryAsk")}
                            onClick={() => onSelectPrompt(item.text)}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary opacity-0 transition-opacity hover:bg-primary/10 group-hover:opacity-100"
                          >
                            <MessageSquarePlus className="size-3" />
                          </button>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-foreground">{item.text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* TAB 2: FILES */}
      {tab === "files" && (
        <div className="flex flex-1 flex-col overflow-hidden p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="truncate font-mono text-[11px] text-muted-foreground">{filePath}</span>
            <div className="flex items-center gap-1">
              {filePath !== "/sandbox/workspace" && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 px-1.5 text-[11px]"
                  onClick={() => setFilePath("/sandbox/workspace")}
                >
                  Root
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-6 px-2 text-[11px]"
                onClick={onOpenFullFiles}
              >
                Open Files
              </Button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto rounded-lg border border-border bg-background/50">
            {files.isPending ? (
              <div className="flex items-center justify-center py-10 text-xs text-muted-foreground">
                <LoaderCircle className="mr-2 size-3.5 animate-spin" />
                Loading…
              </div>
            ) : entries.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                No files in workspace yet.
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {entries.map((entry) => {
                  const isDir = Boolean(entry.is_directory || entry.is_dir || entry.kind === "directory");
                  const fullPath = entry.path || `${filePath}/${entry.name}`;
                  return (
                    <li key={fullPath} className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-muted/40">
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        onClick={() => {
                          if (isDir) setFilePath(fullPath);
                          else onAttachFile({ name: entry.name, path: fullPath });
                        }}
                      >
                        {isDir ? (
                          <Folder className="size-3.5 shrink-0 text-amber-500" />
                        ) : (
                          <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                        )}
                        <span className="truncate font-mono text-[11px] text-foreground">{entry.name}</span>
                      </button>
                      {!isDir && (
                        <a
                          href={hermesFileDownloadUrl(projectId, fullPath)}
                          download={entry.name}
                          className="shrink-0 text-muted-foreground hover:text-foreground"
                          title="Download"
                        >
                          <Download className="size-3.5" />
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SESSION & BUDGET USAGE */}
      {tab === "usage" && (
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="rounded-lg border border-border bg-muted/20 p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-foreground">Runtime Budget</span>
              <Button type="button" size="sm" variant="link" className="h-auto p-0 text-xs" onClick={onOpenBudget}>
                Full breakdown
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="rounded-md border border-border bg-card px-2.5 py-2">
                <div className="text-[10px] text-muted-foreground">Personal tokens</div>
                <div className="text-sm font-semibold tabular-nums text-foreground">
                  {formatCompact(overview?.budget.instanceTotalTokens ?? 0)}
                </div>
              </div>
              <div className="rounded-md border border-border bg-card px-2.5 py-2">
                <div className="text-[10px] text-muted-foreground">Project spend</div>
                <div className="text-sm font-semibold tabular-nums text-foreground">
                  ${(overview?.budget.projectSpendUsd ?? 0).toFixed(2)}
                </div>
              </div>
            </div>
            <Button type="button" size="sm" variant="outline" className="mt-1 h-7 w-full gap-1.5 text-xs" onClick={onOpenBudget}>
              <CreditCard className="size-3.5" />
              Open Budget & Usage
            </Button>
          </div>

          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Active Conversation
            </h3>
            {!conversationId ? (
              <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                Send a message to inspect session turns and tool activity.
              </p>
            ) : timeline.isPending ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <LoaderCircle className="size-3.5 animate-spin" />
                Loading session timeline…
              </div>
            ) : timelineEvents.length === 0 ? (
              <div className="rounded-lg border border-border bg-background/60 p-3 text-xs text-muted-foreground">
                Session <span className="font-mono text-foreground">{conversationId.slice(0, 18)}…</span> active.
              </div>
            ) : (
              <div className="space-y-1.5">
                {timelineEvents.slice(-12).reverse().map((event, idx) => (
                  <div key={idx} className="rounded-md border border-border bg-background/60 px-2.5 py-2 font-mono text-[11px]">
                    <div className="flex items-center justify-between gap-2 text-foreground">
                      <span className="truncate font-medium">
                        {String(event.kind ?? event.type ?? event.role ?? "turn")}
                      </span>
                      {typeof event.tokens === "number" && (
                        <span className="tabular-nums text-muted-foreground">
                          {formatCompact(event.tokens)} tok
                        </span>
                      )}
                    </div>
                    {typeof event.summary === "string" && event.summary && (
                      <p className="mt-0.5 line-clamp-2 font-sans text-xs text-muted-foreground">
                        {event.summary}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </aside>
  );
}
