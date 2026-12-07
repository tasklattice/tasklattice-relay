import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Brain, Database, LoaderCircle, MessageSquarePlus, RefreshCw, Search, Sparkles, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import {
  requestPersonalHermes,
  type PersonalHermesMemorySnapshot,
} from "./personal-hermes-api";

export function PersonalHermesMemoryDrawer({
  projectId,
  userId,
  instanceId,
  open,
  onOpenChange,
  initialSnapshot,
  onSelectPrompt,
}: {
  projectId: string;
  userId: string;
  instanceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialSnapshot: PersonalHermesMemorySnapshot | undefined;
  onSelectPrompt: (prompt: string) => void;
}) {
  const { t } = useTranslation("workPortal");
  const [searchInput, setSearchInput] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");

  const recall = useQuery({
    queryKey: ["personal-hermes-memory", projectId, userId, instanceId, submittedQuery],
    queryFn: ({ signal }) => {
      const qs = submittedQuery ? `?q=${encodeURIComponent(submittedQuery)}` : "";
      return requestPersonalHermes<PersonalHermesMemorySnapshot>(projectId, `/memory${qs}`, { signal });
    },
    enabled: open,
    initialData: submittedQuery ? undefined : initialSnapshot,
  });

  if (!open) return null;

  const data = recall.data ?? initialSnapshot;
  const isDurable = data?.mode === "durable";

  function kindLabel(kind: "fact" | "experience" | "insight") {
    if (kind === "fact") return t("hermes.memoryFacts");
    if (kind === "experience") return t("hermes.memoryExperiences");
    return t("hermes.memoryObservations");
  }

  return (
    <aside className="hermes-memory-rail" aria-label={t("hermes.memoryDrawerTitle")}>
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Database className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-foreground">
              {data?.memoryName ?? t("hermes.memoryDrawerTitle")}
            </h2>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {isDurable && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground hover:text-foreground"
              disabled={recall.isFetching}
              aria-label="Refresh memory"
              onClick={() => void recall.refetch()}
            >
              <RefreshCw className={`size-3.5 ${recall.isFetching ? "animate-spin" : ""}`} />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-foreground"
            aria-label={t("hideBoard")}
            onClick={() => onOpenChange(false)}
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {!isDurable ? (
          <div className="rounded-lg border border-border bg-muted/30 p-3.5 text-xs leading-relaxed text-muted-foreground">
            {t("hermes.memoryNativeHint")}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-md border border-border bg-muted/25 px-2.5 py-2">
                <div className="text-[11px] text-muted-foreground">{t("hermes.memoryFacts")}</div>
                <div className="text-sm font-semibold tabular-nums text-foreground">{data.counts.facts}</div>
              </div>
              <div className="rounded-md border border-border bg-muted/25 px-2.5 py-2">
                <div className="text-[11px] text-muted-foreground">{t("hermes.memoryExperiences")}</div>
                <div className="text-sm font-semibold tabular-nums text-foreground">{data.counts.experiences}</div>
              </div>
              <div className="rounded-md border border-border bg-muted/25 px-2.5 py-2">
                <div className="text-[11px] text-muted-foreground">{t("hermes.memoryObservations")}</div>
                <div className="text-sm font-semibold tabular-nums text-foreground">{data.counts.insights}</div>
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

            {data.mentalModels.length > 0 && !submittedQuery && (
              <section className="space-y-2" aria-label={t("hermes.memoryMentalModels")}>
                <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <Brain className="size-3.5 text-primary" aria-hidden="true" />
                  {t("hermes.memoryMentalModels")}
                </h3>
                <div className="space-y-2">
                  {data.mentalModels.map((model) => (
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

            <section className="space-y-2" aria-label={t("hermes.memoryHighlights")}>
              <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                {t("hermes.memoryHighlights")}
              </h3>
              {recall.isFetching && !data.highlights.length ? (
                <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground" role="status">
                  <LoaderCircle className="size-3.5 animate-spin" />
                  {t("hermes.loading")}
                </div>
              ) : data.highlights.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border bg-muted/20 px-3.5 py-5 text-center text-xs leading-relaxed text-muted-foreground">
                  {t("hermes.memoryEmpty")}
                </div>
              ) : (
                <ul className="space-y-2">
                  {data.highlights.map((item) => (
                    <li key={`${item.kind}-${item.id}`} className="group rounded-lg border border-border bg-background/60 p-3 transition-colors hover:border-primary/35">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                          {kindLabel(item.kind)}
                        </span>
                        <button
                          type="button"
                          title={t("hermes.memoryAsk")}
                          onClick={() => onSelectPrompt(item.text)}
                          className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary opacity-75 transition-opacity hover:bg-primary/10 group-hover:opacity-100"
                        >
                          <MessageSquarePlus className="size-3" />
                          <span>{t("hermes.memoryAsk")}</span>
                        </button>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-foreground">{item.text}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </aside>
  );
}
