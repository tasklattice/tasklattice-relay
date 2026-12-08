import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  ArrowUp,
  AtSign,
  Database,
  FileCode2,
  Globe,
  Plus,
  Slash,
  Sparkles,
  Square,
  Terminal,
  Wrench,
  X,
  type LucideIcon,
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
  section?: "add" | "command";
  icon?: LucideIcon;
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
  canSubmit,
  onPasteFiles,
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
  canSubmit?: boolean;
  onPasteFiles?: (files: File[]) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const inputRef = textareaRef ?? internalRef;
  const [trigger, setTrigger] = useState<ActiveTrigger | null>(null);
  const [manualMenuMode, setManualMenuMode] = useState<"@" | "/" | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  // Close floating menu when clicking outside the composer container.
  useEffect(() => {
    if (!manualMenuMode && !trigger) return;
    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setManualMenuMode(null);
        setTrigger(null);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [manualMenuMode, trigger]);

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

  const menuMode: "@" | "/" | null = trigger ? trigger.mode : manualMenuMode;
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

  const groupedCommands = useMemo(() => {
    const addItems = filteredCommands.filter((cmd) => cmd.section === "add");
    const cmdItems = filteredCommands.filter((cmd) => cmd.section !== "add");
    const groups: Array<{ key: "add" | "command"; heading: string; items: AiSlashCommand[] }> = [];
    if (addItems.length > 0) groups.push({ key: "add", heading: "Add", items: addItems });
    if (cmdItems.length > 0) groups.push({ key: "command", heading: "Commands", items: cmdItems });
    return groups;
  }, [filteredCommands]);

  const orderedCommands = useMemo(
    () => groupedCommands.flatMap((group) => group.items),
    [groupedCommands],
  );

  const menuCount = menuMode === "@" ? filteredMentions.length : menuMode === "/" ? orderedCommands.length : 0;
  const boundedIndex = menuCount > 0 ? Math.min(activeIndex, menuCount - 1) : 0;

  function closeMenu() {
    setTrigger(null);
    setManualMenuMode(null);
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
    if (trigger?.mode === "/") {
      onChange("");
    }
    closeMenu();
    cmd.onSelect();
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
      setManualMenuMode(null);
      setActiveIndex(0);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      {menuMode && menuCount > 0 && (
        <div
          role="listbox"
          aria-label={menuMode === "@" ? "Skills and tools" : "Actions and commands"}
          className="absolute inset-x-0 bottom-full z-20 mb-2 max-h-88 overflow-y-auto rounded-2xl border border-border/80 bg-popover p-2 text-popover-foreground shadow-xl"
        >
          {menuMode === "@" ? (
            <>
              <div className="flex items-center justify-between px-3 py-1 text-[11px] font-medium text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <AtSign className="size-3 text-primary" />
                  Skills & Hermes Tools
                </span>
                <span className="font-mono text-[10px]">↑↓ · Enter · Esc</span>
              </div>
              <ul className="mt-0.5 space-y-0.5">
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
                          "flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors",
                          active ? "bg-muted/90 text-foreground" : "hover:bg-muted/60",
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
            </>
          ) : (
            <div className="space-y-2">
              {groupedCommands.map((group) => {
                const startOffset = groupedCommands
                  .slice(0, groupedCommands.indexOf(group))
                  .reduce((sum, g) => sum + g.items.length, 0);
                return (
                  <div key={group.key}>
                    <div className="px-3 pt-1 pb-1 text-[11px] font-medium text-muted-foreground">
                      {group.heading}
                    </div>
                    <ul className="space-y-0.5">
                      {group.items.map((cmd, localIndex) => {
                        const globalIndex = startOffset + localIndex;
                        const active = globalIndex === boundedIndex;
                        const CmdIcon = cmd.icon ?? Slash;
                        return (
                          <li key={cmd.id}>
                            <button
                              type="button"
                              role="option"
                              aria-selected={active}
                              onMouseEnter={() => setActiveIndex(globalIndex)}
                              onMouseDown={(event) => {
                                event.preventDefault();
                                selectSlashCommand(cmd);
                              }}
                              className={cn(
                                "flex w-full items-center justify-between gap-4 rounded-xl px-3 py-2 text-left transition-colors",
                                active ? "bg-muted/90 text-foreground" : "hover:bg-muted/60",
                              )}
                            >
                              <span className="flex min-w-0 items-center gap-2.5">
                                <CmdIcon className="size-4 shrink-0 text-foreground/75" aria-hidden="true" />
                                <span className="truncate text-[13px] font-medium text-foreground">{cmd.label}</span>
                                <span className="shrink-0 font-mono text-xs text-muted-foreground/80">
                                  {cmd.command}
                                </span>
                              </span>
                              <span className="hidden max-w-[52%] truncate text-xs text-muted-foreground sm:inline">
                                {cmd.description}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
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
          onPaste={(event) => {
            if (!onPasteFiles || disabled) return;
            const items = Array.from(event.clipboardData?.items ?? []);
            const files: File[] = [];
            for (const item of items) {
              if (item.kind === "file") {
                const file = item.getAsFile();
                if (file) files.push(file);
              }
            }
            if (files.length > 0) {
              event.preventDefault();
              onPasteFiles(files);
            }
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
                  const chosen = orderedCommands[boundedIndex];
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
          <div className="flex flex-wrap items-center gap-1">
            {slashCommands.length > 0 && (
              <button
                type="button"
                disabled={disabled}
                aria-label="Add or run command"
                title="Add file or run command (/)"
                aria-expanded={menuMode === "/"}
                onClick={() => {
                  setTrigger(null);
                  setManualMenuMode((prev) => (prev === "/" ? null : "/"));
                  setActiveIndex(0);
                }}
                className={cn(
                  "grid size-7 place-items-center rounded-full transition-colors disabled:opacity-50",
                  menuMode === "/"
                    ? "bg-primary/12 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Plus className={cn("size-4 transition-transform", menuMode === "/" && "rotate-45")} aria-hidden="true" />
              </button>
            )}
            {mentions.length > 0 && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setTrigger(null);
                  setManualMenuMode((prev) => (prev === "@" ? null : "@"));
                  setActiveIndex(0);
                  inputRef.current?.focus();
                }}
                aria-expanded={menuMode === "@"}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors disabled:opacity-50",
                  menuMode === "@"
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <AtSign className="size-3" aria-hidden="true" />
                <span>Skill / Tool</span>
              </button>
            )}
            {toolbarLeft}
            <span id="hermes-composer-hint" className="sr-only">
              {hint}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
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
                disabled={disabled || !(canSubmit ?? Boolean(value.trim()))}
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
