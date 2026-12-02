import { useMemo, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface ResourceSelectorItem {
  id: string;
  label: string;
  description?: string | undefined;
  meta?: string | undefined;
  iconNode?: ReactNode;
}

export function ResourceSelectorGroup({
  icon,
  items,
  onToggle,
  searchable = false,
  selectedIds,
  title,
  wide = false,
}: {
  icon: ReactNode;
  items: readonly ResourceSelectorItem[];
  onToggle: (id: string) => void;
  searchable?: boolean;
  selectedIds: readonly string[];
  title: string;
  wide?: boolean;
}) {
  const [query, setQuery] = useState("");
  const showSearch = searchable || items.length > 6;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.description?.toLowerCase().includes(q) ?? false) ||
        (item.meta?.toLowerCase().includes(q) ?? false),
    );
  }, [items, query]);

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
          {icon}
          {title}
        </div>
        <Badge variant="secondary" className="font-mono text-[11px] tabular-nums">
          {selectedIds.length}/{items.length}
        </Badge>
      </div>
      {showSearch && items.length > 0 ? (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Filter ${title.toLowerCase()}…`}
            className="h-8 pl-8 text-xs"
          />
        </div>
      ) : null}
      {items.length ? (
        filtered.length ? (
          <div
            className={cn(
              "grid gap-2",
              wide ? "grid-cols-1" : "sm:grid-cols-2",
              items.length > 8 && "max-h-72 overflow-y-auto pr-1",
            )}
          >
            {filtered.map((item) => {
              const checked = selectedIds.includes(item.id);
              return (
                <label
                  key={item.id}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-xs transition-colors",
                    checked
                      ? "border-primary/45 bg-primary/[0.06] shadow-xs"
                      : "bg-card hover:border-foreground/20 hover:bg-muted/35",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggle(item.id)}
                    className="size-4 shrink-0 accent-primary"
                  />
                  {item.iconNode ? item.iconNode : null}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-foreground">
                        {item.label}
                      </span>
                      {item.meta ? (
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                          {item.meta}
                        </span>
                      ) : null}
                    </span>
                    {item.description ? (
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {item.description}
                      </span>
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            No {title.toLowerCase()} match "{query.trim()}".
          </p>
        )
      ) : (
        <p className="text-xs text-muted-foreground">
          None configured in this Project.
        </p>
      )}
    </div>
  );
}
