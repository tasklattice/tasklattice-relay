import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  ArrowUp,
  AtSign,
  Database,
  FileCode2,
  Globe,
  Slash,
  Sparkles,
  Square,
  Terminal,
  Wrench,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export interface AiMentionItem {
  kind: "skill" | "tool";
  id: string;
  label: string;
  category?: string;
  description?: string;
  bound?: boolean;
}

export interface AiSlashCommand {
  id: string;
  command: string;
  label: string;
  description: string;
  onSelect: () => void;
}

interface ActiveTrigger {
  mode: "@" | "/";
  start: number;
  end: number;
  query: string;
}

function detectTrigger(value: string, cursor: number): ActiveTrigger | null {
  const before = value.slice(0, cursor);
  // Slash command only at the very beginning of the input
  if (/^\/[^\s]*$/.test(before)) {
    return { mode: "/", start: 0, end: cursor, query: before.slice(1) };
  }
  // @ mention at start of input or immediately after whitespace
  const atMatch = /(^|\s)@([^\s@]*)$/.exec(before);
  if (atMatch) {
    const start = atMatch.index + atMatch[1]!.length;
    return { mode: "@", start, end: cursor, query: atMatch[2] ?? "" };
  }
  return null;
}

function mentionIcon(item: AiMentionItem) {
  if (item.kind === "skill") return Sparkles;
  const lower = item.id.toLowerCase();
  if (lower.includes("mem")) return Database;
  if (lower.includes("term")) return Terminal;
  if (lower.includes("file")) return FileCode2;
  if (lower.includes("web")) return Globe;
  return Wrench;
}

export function AiPromptComposer({
  value,
  onChange,
  onSubmit,
  onStop,
  streaming,
  disabled,
  placeholder,
  hint,
  sendLabel,
  stopLabel,
  mentions,
  selectedMentions,
  onSelectedMentionsChange,
  slashCommands = [],
  textareaRef,
  toolbarLeft,
  toolbarRight,
  topSlot,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop?: () => void;
  streaming?: boolean;
  disabled?: boolean;
  placeholder: string;
  hint: string;
  sendLabel: string;
  stopLabel: string;
  mentions: readonly AiMentionItem[];
  selectedMentions: readonly AiMentionItem[];
  onSelectedMentionsChange: (next: AiMentionItem[]) => void;
  slashCommands?: readonly AiSlashCommand[];
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  toolbarLeft?: ReactNode;
  toolbarRight?: ReactNode;
  topSlot?: ReactNode;
}) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const inputRef = textareaRef ?? internalRef;
  const [trigger, setTrigger] = useState<ActiveTrigger | null>(null);
  const [manualMenuOpen, setManualMenuOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  // Smoothly auto-resize textarea height
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [value, inputRef]);

  const selectedKeys = useMemo(
    () => new Set(selectedMentions.map((item) => `${item.kind}:${item.id}`)),
    [selectedMentions],
  );

  const menuMode: "@" | "/" | null = trigger ? trigger.mode : manualMenuOpen ? "@" : null;
  const query = (trigger?.query ?? "").trim().toLowerCase();

  const filteredMentions = useMemo(() => {
    if (menuMode !== "@") return [];
    return mentions.filter((item) => {
      if (selectedKeys.has(`${item.kind}:${item.id}`)) return false;
      if (!query) return true;
      return `${item.id} ${item.label} ${item.category ?? ""} ${item.description ?? ""}`
        .toLowerCase()
        .includes(query);
    }).slice(0, 12);
  }, [mentions, menuMode, query, selectedKeys]);

  const filteredCommands = useMemo(() => {
    if (menuMode !== "/") return [];
    return slashCommands.filter((cmd) => {
      if (!query) return true;
      return `${cmd.command} ${cmd.label} ${cmd.description}`.toLowerCase().includes(query);
    });
  }, [menuMode, query, slashCommands]);

  const menuCount = menuMode === "@" ? filteredMentions.length : menuMode === "/" ? filteredCommands.length : 0;
  const boundedIndex = menuCount > 0 ? Math.min(activeIndex, menuCount - 1) : 0;

  function closeMenu() {
    setTrigger(null);
    setManualMenuOpen(false);
    setActiveIndex(0);
  }

  function selectMention(item: AiMentionItem) {
    if (!selectedKeys.has(`${item.kind}:${item.id}`)) {
      onSelectedMentionsChange([...selectedMentions, item]);
    }
    if (trigger && trigger.mode === "@") {
      const nextValue = `${value.slice(0, trigger.start)}${value.slice(trigger.end)}`.replace(/^\s+/, "");
      onChange(nextValue);
    }
    closeMenu();
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function selectSlashCommand(cmd: AiSlashCommand) {
    onChange("");
    closeMenu();
    cmd.onSelect();
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function removeMention(target: AiMentionItem) {
    onSelectedMentionsChange(
      selectedMentions.filter((item) => !(item.kind === target.kind && item.id === target.id)),
    );
    inputRef.current?.focus();
  }

  function syncTrigger(nextValue: string, cursor: number | null) {
    if (cursor === null) {
      setTrigger(null);
      return;
    }
    const found = detectTrigger(nextValue, cursor);
    setTrigger(found);
    if (found) {
      setManualMenuOpen(false);
      setActiveIndex(0);
    }
  }

  return (
    <div className="relative">
      {menuMode && menuCount > 0 && (
        <div
          role="listbox"
          aria-label={menuMode === "@" ? "Skills and tools" : "Commands"}
          className="absolute inset-x-0 bottom-full z-20 mb-2 max-h-72 overflow-y-auto rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
        >
          <div className="flex items-center justify-between px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            <span className="flex items-center gap-1.5">
              {menuMode === "@" ? <AtSign className="size-3 text-primary" /> : <Slash className="size-3 text-primary" />}
              {menuMode === "@" ? "Skills & Hermes Tools" : "Commands"}
            </span>
            <span className="font-mono text-[10px]">↑↓ · Enter · Esc</span>
          </div>

          {menuMode === "@" ? (
            <ul className="space-y-0.5">
              {filteredMentions.map((item, index) => {
                const Icon = mentionIcon(item);
                const active = index === boundedIndex;
                return (
                  <li key={`${item.kind}:${item.id}`}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setActiveIndex(index)}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        selectMention(item);
                      }}
                      className={cn(
                        "flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                        active ? "bg-accent text-accent-foreground" : "hover:bg-accent/60",
                      )}
                    >
                      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border border-border bg-background text-primary">
                        <Icon className="size-3.5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-semibold text-foreground">{item.label}</span>
                          {item.category && (
                            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {item.category}
                            </span>
                          )}
                          {item.bound && (
                            <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                              Active
                            </span>
                          )}
                        </div>
                        {item.description && (
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{item.description}</p>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="space-y-0.5">
              {filteredCommands.map((cmd, index) => {
                const active = index === boundedIndex;
                return (
                  <li key={cmd.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setActiveIndex(index)}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        selectSlashCommand(cmd);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors",
                        active ? "bg-accent text-accent-foreground" : "hover:bg-accent/60",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-primary">/{cmd.command}</span>
                          <span className="text-xs font-medium text-foreground">{cmd.label}</span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{cmd.description}</p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <div className="hermes-composer-card">
        {(selectedMentions.length > 0 || topSlot) && (
          <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5">
            {selectedMentions.map((item) => {
              const Icon = mentionIcon(item);
              return (
                <span
                  key={`${item.kind}:${item.id}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 py-0.5 ps-2 pe-1 text-xs font-medium text-primary"
                >
                  <Icon className="size-3 shrink-0" aria-hidden="true" />
                  <span>@{item.label}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${item.label}`}
                    onClick={() => removeMention(item)}
                    className="grid size-4 place-items-center rounded-full hover:bg-primary/20"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              );
            })}
            {topSlot}
          </div>
        )}

        <Textarea
          ref={inputRef}
          className="max-h-42 min-h-[2.75rem] w-full resize-none overflow-y-auto border-0 bg-transparent px-3.5 pt-3 pb-1.5 text-sm leading-relaxed focus-visible:ring-0 dark:bg-transparent"
          rows={1}
          maxLength={16_000}
          aria-label={placeholder}
          aria-describedby="hermes-composer-hint"
          placeholder={placeholder}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            syncTrigger(event.target.value, event.target.selectionStart);
          }}
          onClick={(event) => syncTrigger(event.currentTarget.value, event.currentTarget.selectionStart)}
          onBlur={() => {
            // Defer closing slightly so option clicks complete cleanly.
            window.setTimeout(() => setManualMenuOpen(false), 120);
          }}
          onKeyDown={(event) => {
            if (menuMode && menuCount > 0) {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActiveIndex((prev) => (prev + 1) % menuCount);
                return;
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setActiveIndex((prev) => (prev - 1 + menuCount) % menuCount);
                return;
              }
              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                if (menuMode === "@") {
                  const chosen = filteredMentions[boundedIndex];
                  if (chosen) selectMention(chosen);
                } else {
                  const chosen = filteredCommands[boundedIndex];
                  if (chosen) selectSlashCommand(chosen);
                }
                return;
              }
              if (event.key === "Escape") {
                event.preventDefault();
                closeMenu();
                return;
              }
            }

            if (event.key === "Backspace" && !value && selectedMentions.length > 0) {
              onSelectedMentionsChange(selectedMentions.slice(0, -1));
              return;
            }

            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onSubmit();
            }
          }}
        />

        <div className="hermes-composer-toolbar">
          <div className="flex flex-wrap items-center gap-1.5">
            {mentions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setTrigger(null);
                  setManualMenuOpen((prev) => !prev);
                  setActiveIndex(0);
                  inputRef.current?.focus();
                }}
                aria-expanded={manualMenuOpen || trigger?.mode === "@"}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                  manualMenuOpen || trigger?.mode === "@"
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <AtSign className="size-3" aria-hidden="true" />
                <span>Skill / Tool</span>
              </button>
            )}
            {toolbarLeft}
            <span id="hermes-composer-hint" className="hidden text-[11px] text-muted-foreground/80 sm:inline">
              {hint}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {toolbarRight}
            {streaming ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 rounded-full px-3 text-xs"
                aria-label={stopLabel}
                title={stopLabel}
                onClick={onStop}
              >
                <Square className="size-3 fill-current" />
                <span>{stopLabel}</span>
              </Button>
            ) : (
              <Button
                type="submit"
                size="icon"
                className="size-8 rounded-full"
                disabled={disabled || !value.trim()}
                aria-label={sendLabel}
                title={sendLabel}
              >
                <ArrowUp className="size-4" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
