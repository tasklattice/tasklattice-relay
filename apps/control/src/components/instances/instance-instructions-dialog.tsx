import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { EntitySheet } from "@/components/shared/entity-sheet";
import { Button } from "@/components/ui/button";

export function InstanceInstructionsDialog({ managedBy, onOpenChange, open, prompt }: {
  managedBy: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  prompt?: string;
}) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    window.setTimeout(() => setCopyState("idle"), 1600);
  };

  return (
    <EntitySheet
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setCopyState("idle");
      }}
      width="lg"
      eyebrow="System Prompt"
      title={`${managedBy} prompt`}
      description="Read-only system prompt captured when this Agent was created."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button type="button" variant="secondary" disabled={!prompt} onClick={() => void copy()}>
            {copyState === "copied" ? <Check className="size-4" /> : <Copy className="size-4" />}
            {copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy failed" : "Copy prompt"}
          </Button>
        </>
      }
    >
      {prompt ? (
        <pre className="whitespace-pre-wrap break-words rounded-lg border bg-muted/25 p-4 font-mono text-xs leading-6 text-foreground/90">
          {prompt}
        </pre>
      ) : (
        <p className="text-sm text-muted-foreground">
          No system prompt is attached to this Agent.
        </p>
      )}
    </EntitySheet>
  );
}
