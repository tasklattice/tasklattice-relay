import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const CATALOG_SHELL_GRID =
  "grid gap-5 lg:grid-cols-[248px_minmax(0,1fr)] xl:grid-cols-[264px_minmax(0,1fr)]";

export const CATALOG_CARD_GRID =
  "grid gap-3 md:grid-cols-2 xl:grid-cols-3";

export const CATALOG_CARD_CLASS =
  "group flex flex-col rounded-lg border bg-card p-4 transition-[border-color,background-color] duration-150 hover:border-primary/25 hover:bg-accent/15";

export const CATALOG_ICON_BOX_CLASS =
  "grid size-9 shrink-0 place-items-center rounded-md border bg-background";

export const CATALOG_CARD_TITLE_CLASS =
  "block text-sm font-semibold leading-5 tracking-[-0.01em] text-foreground transition-colors group-hover:text-link";

export const CATALOG_CARD_DESC_CLASS =
  "mt-1.5 line-clamp-2 block text-xs leading-5 text-muted-foreground";

export const CATALOG_CARD_META_CLASS =
  "block text-[11px] font-medium text-muted-foreground";

export function formatEnumStatusLabel(status: string): string {
  const normalized = status.trim();
  if (!normalized) return "";
  return normalized
    .toLowerCase()
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function CatalogFilterSidebar({
  activeCount,
  children,
  controlsId,
  mobileOpen,
  onClear,
  onToggleMobile,
  title,
}: {
  activeCount: number;
  children: ReactNode;
  controlsId: string;
  mobileOpen: boolean;
  onClear: () => void;
  onToggleMobile: () => void;
  title: string;
}) {
  return (
    <aside className="self-start border-b pb-5 lg:sticky lg:top-24 lg:border-b-0 lg:border-r lg:pb-0 lg:pr-5">
      <div className="flex min-h-9 items-center justify-between gap-3">
        <Button
          type="button"
          variant="ghost"
          className="h-9 px-0 text-sm font-semibold lg:pointer-events-none"
          aria-expanded={mobileOpen}
          aria-controls={controlsId}
          onClick={onToggleMobile}
        >
          {title}
          {activeCount ? (
            <span className="grid size-5 place-items-center rounded-full bg-primary text-[11px] font-medium tabular-nums text-primary-foreground">
              {activeCount}
            </span>
          ) : null}
          <ChevronDown
            className={cn(
              "ml-1 size-3.5 transition-transform lg:hidden",
              mobileOpen && "rotate-180",
            )}
          />
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-8 px-2 text-xs text-muted-foreground"
          disabled={!activeCount}
          onClick={onClear}
        >
          Clear
        </Button>
      </div>
      <div
        id={controlsId}
        className={cn(
          "gap-x-5 sm:grid-cols-2 lg:grid lg:grid-cols-1",
          mobileOpen ? "grid" : "hidden",
        )}
      >
        {children}
      </div>
    </aside>
  );
}

export function CatalogFilterGroup({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <details open className="group border-t py-3.5 first:border-t-0">
      <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between py-1 text-xs font-semibold text-foreground focus-visible:outline-2">
        {title}
        <ChevronDown className="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-1.5 flex flex-wrap gap-1.5 pt-0.5">{children}</div>
    </details>
  );
}

export function CatalogFilterChip({
  active,
  count,
  label,
  onClick,
}: {
  active: boolean;
  count: number;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex min-h-8 items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/30",
        active
          ? "border-primary/30 bg-primary/10 font-medium text-link"
          : "border-transparent bg-muted/70 text-foreground hover:bg-muted",
      )}
    >
      <span>{label}</span>
      <span
        className={cn(
          "ml-auto tabular-nums",
          active ? "text-link/80" : "text-muted-foreground",
        )}
      >
        {count}
      </span>
    </button>
  );
}
