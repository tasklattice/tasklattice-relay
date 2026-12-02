import { useEffect, useState } from "react";
import { Check, Copy, RotateCcw } from "lucide-react";
import { StructuredSystemPromptEditor } from "@/components/agents/structured-system-prompt-editor";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";

export function SystemPromptViewer({
  allowEmpty = false,
  defaultPrompt,
  onApply,
  onOpenChange,
  open,
  presetName,
  prompt,
}: {
  allowEmpty?: boolean;
  defaultPrompt: string;
  onApply: (prompt: string) => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  prompt: string;
  presetName: string;
}) {
  const [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState(prompt);
  const isValid = allowEmpty ? true : draft.trim().length >= 10;
  const isDefault = draft === defaultPrompt;
  const isChanged = draft !== prompt;

  useEffect(() => {
    if (open) setDraft(prompt);
  }, [open, prompt]);

  const copyPrompt = async () => {
    await navigator.clipboard.writeText(draft);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <Sheet open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) setCopied(false); }}>
      <SheetContent side="right" className="w-[min(92vw,42rem)] sm:max-w-[42rem]">
        <SheetHeader className="border-b px-6 py-5 pr-14">
          <SheetTitle className="text-xl">Override System Prompt</SheetTitle>
          <SheetDescription>
            Customize the System Prompt for this Agent only. The {presetName} Persona remains unchanged.
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-6">
          <StructuredSystemPromptEditor
            id="instance-system-prompt"
            label="System Prompt"
            value={draft}
            onChange={setDraft}
            rows={14}
            minHeightClassName="min-h-[19rem]"
            ariaInvalid={!isValid}
            headerActions={(
              <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => void copyPrompt()}>
                {copied ? <Check className="size-3" /> : <Copy className="size-3" />} {copied ? "Copied" : "Copy"}
              </Button>
            )}
          />
          <p className={`text-xs ${isValid ? "text-muted-foreground" : "text-destructive"}`}>
            {isValid
              ? isDefault
                ? `Using the ${presetName} default System Prompt.`
                : "Overridden for this Agent."
              : "System Prompt requires at least 10 characters."}
          </p>
        </div>
        <SheetFooter className="border-t px-6 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <SheetClose asChild><Button variant="outline">Cancel</Button></SheetClose>
          <div className="flex min-w-0 flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            <Button type="button" variant="ghost" disabled={isDefault} onClick={() => setDraft(defaultPrompt)}>
              <RotateCcw /> Reset to Persona default
            </Button>
            <Button
              type="button"
              disabled={!isValid || !isChanged}
              onClick={() => {
                onApply(draft);
                onOpenChange(false);
              }}
            >
              Apply Override
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
