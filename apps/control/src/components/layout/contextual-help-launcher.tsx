import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  BookOpen,
  CircleHelp,
  Keyboard,
  LifeBuoy,
  Sparkles,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { HelpTopicId } from "@/lib/help-content";
import { cn } from "@/lib/utils";
import { getProjectRuntime } from "@/services/project";

interface ContextualDocSuggestion {
  topic: HelpTopicId;
  label: string;
}

function resolveContextualDoc(pathname: string): ContextualDocSuggestion {
  const path = pathname.toLowerCase();
  if (path.includes("/audit-logs")) {
    return { topic: "auditor", label: "Audit Logs & Evidence Guide" };
  }
  if (path.includes("/requests")) {
    return { topic: "reviewer", label: "Approval & Review Guide" };
  }
  if (
    path.includes("/instances")
    || path.includes("/personas")
    || path.includes("/skills")
    || path.includes("/mcp-servers")
    || path.includes("/vector-databases")
    || path.includes("/memory")
    || path.includes("/traces")
    || path.includes("/evaluations")
    || path.includes("/agent-garden")
  ) {
    return { topic: "developer", label: "Agent & Runtime Developer Guide" };
  }
  if (path.includes("/platform/settings") || path.includes("/departments/")) {
    return { topic: "maintenance", label: "Platform Operations & Maintenance" };
  }
  if (
    path.includes("/cost")
    || path.includes("/setting")
    || path.includes("/access-policies")
    || path.includes("/runtime-policies")
    || path.includes("/workload-identity")
  ) {
    return { topic: "admin", label: "Project Admin, Quotas & Governance" };
  }
  return { topic: "admin", label: "Getting Started Guide" };
}

export function ContextualHelpLauncher({
  pathname,
  projectId,
  projectName,
}: {
  pathname: string;
  projectId: string | null;
  projectName?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const suggestion = resolveContextualDoc(pathname);

  const runtimeQuery = useQuery({
    queryKey: ["help-launcher-runtime", projectId],
    queryFn: () => getProjectRuntime(projectId!),
    enabled: open && Boolean(projectId),
    staleTime: 30_000,
    retry: false,
  });

  const runtimeStatus = runtimeQuery.data?.status?.toUpperCase();
  const runtimeDot =
    runtimeStatus === "READY"
      ? "bg-emerald-500"
      : runtimeStatus === "FAILED" || runtimeStatus === "DEGRADED"
        ? "bg-destructive"
        : runtimeStatus
          ? "bg-amber-500"
          : "bg-muted-foreground/50";
  const runtimeLabel =
    runtimeStatus === "READY"
      ? "Runtime Ready"
      : runtimeStatus === "FAILED" || runtimeStatus === "DEGRADED"
        ? "Runtime Attention"
        : runtimeStatus
          ? `Runtime ${runtimeStatus.toLowerCase()}`
          : "Checking runtime…";

  return (
    <div className="fixed right-5 bottom-5 z-30 hidden sm:block">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="Help and documentation"
            title="Help & documentation"
            className={cn(
              "grid size-9 place-items-center rounded-full border border-border/80 bg-card/95 text-muted-foreground shadow-sm backdrop-blur-xs transition-colors",
              "hover:border-foreground/25 hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
              open && "border-primary/40 text-foreground",
            )}
          >
            <CircleHelp className="size-4" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          sideOffset={10}
          className="w-72 rounded-2xl border-border/80 p-1.5 shadow-xl"
        >
          <div className="space-y-0.5">
            <Link
              to="/document"
              search={{ topic: suggestion.topic }}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-xl bg-primary/[0.06] px-2.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-primary/[0.12]"
            >
              <Sparkles className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{suggestion.label}</span>
              <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>

            <Link
              to="/document"
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs text-foreground/90 transition-colors hover:bg-muted/70 hover:text-foreground"
            >
              <BookOpen className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">All Documentation</span>
              <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>

            <Link
              to="/document"
              search={{ topic: "troubleshooting" }}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs text-foreground/90 transition-colors hover:bg-muted/70 hover:text-foreground"
            >
              <LifeBuoy className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">Troubleshooting</span>
              <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </div>

          <div className="my-1.5 border-t border-border/70" />

          <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-2">
              <Keyboard className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Toggle sidebar</span>
            </span>
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
              ⌘B
            </kbd>
          </div>

          {projectId ? (
            <>
              <div className="my-1.5 border-t border-border/70" />
              <Link
                to="/$projectId/setting"
                params={{ projectId }}
                onClick={() => setOpen(false)}
                className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              >
                <span className="inline-flex min-w-0 items-center gap-2">
                  <span className={cn("size-2 shrink-0 rounded-full", runtimeDot)} aria-hidden="true" />
                  <span className="truncate">{runtimeLabel}</span>
                </span>
                {projectName ? (
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground/80">
                    {projectName}
                  </span>
                ) : null}
              </Link>
            </>
          ) : null}
        </PopoverContent>
      </Popover>
    </div>
  );
}
