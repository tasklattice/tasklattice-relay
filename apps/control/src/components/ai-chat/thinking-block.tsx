import { useEffect, useState } from "react";
import { Brain, ChevronRight, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export function ThinkingBlock({
  text,
  streaming,
  label = "Thinking",
}: {
  text: string;
  streaming?: boolean;
  label?: string;
}) {
  const [open, setOpen] = useState(Boolean(streaming));

  // Auto-collapse once streaming finishes so the final reply stays front-and-center.
  useEffect(() => {
    if (!streaming) setOpen(false);
  }, [streaming]);

  if (!text.trim()) return null;

  return (
    <div className="overflow-hidden rounded-lg border border-border/80 bg-muted/30 text-xs">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        {streaming ? (
          <LoaderCircle className="size-3.5 shrink-0 animate-spin text-primary" aria-hidden="true" />
        ) : (
          <Brain className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
        )}
        <span className="font-medium">{label}</span>
        <ChevronRight
          className={cn("ms-auto size-3.5 transition-transform", open && "rotate-90")}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div className="border-t border-border/70 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap [overflow-wrap:anywhere]">
          {text}
        </div>
      )}
    </div>
  );
}
