import { Check, ChevronDown, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import type { PermissionItem } from "@/features/account/permission-groups";
import { cn } from "@/lib/utils";

function formatCapabilityLabel(capability: string): string {
  return capability
    .replace(/^CAP_/, "")
    .toLowerCase()
    .split("_")
    .map((word) => {
      if (word === "mcp") return "MCP";
      if (word === "a2a") return "A2A";
      if (word === "id") return "ID";
      if (word === "sso") return "SSO";
      if (word === "api") return "API";
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

export function ProjectPermissionLegend() {
  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground"
      aria-label="Permission status legend"
    >
      <span className="inline-flex items-center gap-1.5">
        <Check className="size-3.5 text-success" />
        Granted
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Minus className="size-3.5 text-muted-foreground/60" />
        Not granted
      </span>
    </div>
  );
}

export function ProjectPermissionGroup({
  defaultOpen = false,
  items,
  showAll = false,
  title,
}: {
  defaultOpen?: boolean;
  description?: string;
  items: readonly PermissionItem[];
  showAll?: boolean;
  title: string;
}) {
  const enabledCount = items.filter((item) => item.enabled).length;
  const visibleItems = showAll ? items : items.filter((item) => item.enabled);

  return (
    <Collapsible
      defaultOpen={defaultOpen}
      className="group/permission overflow-hidden rounded-md border bg-card"
    >
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center gap-3 px-4 py-2.5 text-left outline-none transition-colors hover:bg-muted/35 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/35"
        >
          <span className="min-w-0 flex-1 text-sm font-medium text-foreground">
            {title}
          </span>
          <Badge
            variant={enabledCount > 0 ? "secondary" : "outline"}
            className="font-mono text-[11px] tabular-nums"
            aria-label={`${enabledCount} of ${items.length} permissions granted`}
          >
            {enabledCount}/{items.length}
          </Badge>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/permission:rotate-180" />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        {visibleItems.length ? (
          <ul className="grid gap-x-6 gap-y-2 border-t bg-muted/15 px-4 py-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {visibleItems.map(({ capability, enabled }) => (
              <li
                key={capability}
                title={capability}
                className="flex min-w-0 items-center gap-2"
              >
                {enabled ? (
                  <Check
                    aria-label="Granted"
                    className="size-3.5 shrink-0 text-success"
                  />
                ) : (
                  <Minus
                    aria-label="Not granted"
                    className="size-3.5 shrink-0 text-muted-foreground/50"
                  />
                )}
                <span
                  className={cn(
                    "truncate text-xs leading-5",
                    enabled ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {formatCapabilityLabel(capability)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-t bg-muted/15 px-4 py-3 text-xs text-muted-foreground">
            No permissions granted in this domain for the active role.
          </p>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
