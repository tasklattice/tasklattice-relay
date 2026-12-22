import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AgentPlatformId, TerminalTarget } from "@tali/contracts";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  ClipboardPaste,
  Eraser,
  Maximize2,
  Minimize2,
  Minus,
  PanelBottom,
  Plus,
  RefreshCw,
  Search,
  SquareTerminal,
  X,
} from "lucide-react";
import {
  AgentTerminal,
  type AgentTerminalHandle,
  type TerminalConnectionSnapshot,
} from "@/components/shared/terminal";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { resetTerminalSession } from "@/lib/terminal-session";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import { cn } from "@/lib/utils";

const FONT_SIZE_KEY = "tali.terminal.fontSize";
const DRAWER_HEIGHT_KEY = "tali.terminal.drawerHeight";
const MIN_FONT_SIZE = 11;
const MAX_FONT_SIZE = 20;
const DEFAULT_FONT_SIZE = 13;
export const DEFAULT_DRAWER_HEIGHT = 420;
export const MIN_DRAWER_HEIGHT = 220;

export interface TerminalTabSession {
  connection: TerminalConnectionSnapshot;
  id: string;
  reconnectAttempt: number;
  targetId: string;
  title: string;
}

const statusLabels: Record<TerminalConnectionSnapshot["state"], string> = {
  connecting: "Connecting…",
  connected: "Connected",
  closed: "Disconnected",
  error: "Connection failed",
};

function targetLabel(target: TerminalTarget): string {
  return target.displayName ?? target.containerName;
}

function readStoredNumber(key: string, fallback: number, min: number, max: number): number {
  if (typeof window === "undefined") return fallback;
  try {
    const parsed = Number(window.localStorage.getItem(key));
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max) return parsed;
  } catch {
    // Ignore restricted storage.
  }
  return fallback;
}

function writeStoredNumber(key: string, value: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Ignore restricted storage.
  }
}

function StatusDot({ state }: { state: TerminalConnectionSnapshot["state"] }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        state === "connected" && "bg-emerald-400 shadow-[0_0_0_2px_rgb(52_211_153/0.18)]",
        state === "connecting" && "animate-pulse bg-amber-400",
        (state === "closed" || state === "error") && "bg-red-400",
      )}
    />
  );
}

function ToolbarIconButton({
  active,
  disabled,
  label,
  onClick,
  children,
  buttonRef,
}: {
  active?: boolean;
  buttonRef?: React.Ref<HTMLButtonElement>;
  children: React.ReactNode;
  disabled?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          ref={buttonRef}
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          aria-label={label}
          onClick={onClick}
          className={cn(
            "size-7 rounded-sm text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 focus-visible:ring-1 focus-visible:ring-[#b9f45a]/70",
            active && "bg-white/[0.1] text-zinc-100",
          )}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" className="text-xs">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

export function useAgentTerminalWorkspace(
  agentId: string,
  targets: TerminalTarget[],
) {
  const availableTargets = useMemo(
    () => targets.filter((target) => target.available),
    [targets],
  );
  const primaryTarget = useMemo(
    () =>
      availableTargets.find((target) => target.primary) ?? availableTargets[0],
    [availableTargets],
  );
  const tabCounter = useRef(1);
  const [tabs, setTabs] = useState<TerminalTabSession[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>("");
  const [drawerHeight, setDrawerHeight] = useState<number>(() =>
    readStoredNumber(DRAWER_HEIGHT_KEY, DEFAULT_DRAWER_HEIGHT, MIN_DRAWER_HEIGHT, 900),
  );
  const [drawerExpanded, setDrawerExpanded] = useState(false);

  const createTabObject = useCallback(
    (target: TerminalTarget, currentTabs: TerminalTabSession[]): TerminalTabSession => {
      const index = tabCounter.current++;
      const base = targetLabel(target);
      const existingSameTarget = currentTabs.filter(
        (tab) => tab.targetId === target.id,
      ).length;
      return {
        id: `t-${index}`,
        targetId: target.id,
        title: existingSameTarget === 0 && currentTabs.length === 0 ? base : `${base} ${index}`,
        reconnectAttempt: 0,
        connection: { state: "connecting" },
      };
    },
    [],
  );

  const ensureAtLeastOneTab = useCallback(() => {
    if (!primaryTarget) return;
    setTabs((current) => {
      if (current.length > 0) return current;
      const first = createTabObject(primaryTarget, []);
      setActiveTabId(first.id);
      return [first];
    });
  }, [createTabObject, primaryTarget]);

  const addTab = useCallback(
    (targetId?: string) => {
      const target =
        availableTargets.find((item) => item.id === targetId) ?? primaryTarget;
      if (!target) return;
      setTabs((current) => {
        const next = createTabObject(target, current);
        setActiveTabId(next.id);
        return [...current, next];
      });
    },
    [availableTargets, createTabObject, primaryTarget],
  );

  const closeTab = useCallback(
    (tabId: string): boolean => {
      let becameEmpty = false;
      setTabs((current) => {
        const closing = current.find((tab) => tab.id === tabId);
        if (closing) {
          resetTerminalSession(`agent/${agentId}/${closing.targetId}/${closing.id}`);
        }
        const remaining = current.filter((tab) => tab.id !== tabId);
        if (remaining.length === 0) {
          becameEmpty = true;
          setActiveTabId("");
          return [];
        }
        setActiveTabId((prevActive) => {
          if (prevActive !== tabId) return prevActive;
          const closedIndex = current.findIndex((tab) => tab.id === tabId);
          return (
            remaining[Math.min(closedIndex, remaining.length - 1)]?.id ??
            remaining[0]!.id
          );
        });
        return remaining;
      });
      return becameEmpty;
    },
    [agentId],
  );

  const closeAllTabs = useCallback(() => {
    setTabs((current) => {
      for (const tab of current) {
        resetTerminalSession(`agent/${agentId}/${tab.targetId}/${tab.id}`);
      }
      return [];
    });
    setActiveTabId("");
  }, [agentId]);

  const updateConnection = useCallback(
    (tabId: string, snapshot: TerminalConnectionSnapshot) => {
      setTabs((current) =>
        current.map((tab) =>
          tab.id === tabId ? { ...tab, connection: snapshot } : tab,
        ),
      );
    },
    [],
  );

  const reconnectTab = useCallback((tabId: string) => {
    setTabs((current) =>
      current.map((tab) =>
        tab.id === tabId
          ? {
              ...tab,
              reconnectAttempt: tab.reconnectAttempt + 1,
              connection: { state: "connecting" },
            }
          : tab,
      ),
    );
  }, []);

  const updateDrawerHeight = useCallback((nextHeight: number) => {
    const maxHeight =
      typeof window !== "undefined"
        ? Math.max(MIN_DRAWER_HEIGHT + 120, Math.round(window.innerHeight * 0.85))
        : 800;
    const clamped = Math.max(MIN_DRAWER_HEIGHT, Math.min(maxHeight, Math.round(nextHeight)));
    setDrawerHeight(clamped);
    writeStoredNumber(DRAWER_HEIGHT_KEY, clamped);
  }, []);

  // Reset workspace cleanly if switching to another instance.
  const previousAgentId = useRef(agentId);
  useEffect(() => {
    if (previousAgentId.current !== agentId) {
      previousAgentId.current = agentId;
      tabCounter.current = 1;
      setTabs([]);
      setActiveTabId("");
      setDrawerExpanded(false);
    }
  }, [agentId]);

  return {
    activeTabId,
    addTab,
    availableTargets,
    closeAllTabs,
    closeTab,
    drawerExpanded,
    drawerHeight,
    ensureAtLeastOneTab,
    reconnectTab,
    setActiveTabId,
    setDrawerExpanded,
    tabs,
    updateConnection,
    updateDrawerHeight,
  };
}

export interface AgentTerminalWorkspaceProps {
  activeTabId: string;
  agentId: string;
  agentPlatform: AgentPlatformId;
  drawerExpanded?: boolean;
  drawerHeight?: number;
  mode: "tab" | "drawer";
  onActiveTabChange: (tabId: string) => void;
  onAddTab: (targetId?: string) => void;
  onCloseDrawer?: () => void;
  onCloseTab: (tabId: string) => void;
  onConnectionChange: (tabId: string, snapshot: TerminalConnectionSnapshot) => void;
  onDockToDrawer?: () => void;
  onDrawerHeightChange?: (height: number) => void;
  onExpandFullTab?: () => void;
  onMinimizeDrawer?: () => void;
  onReconnectTab: (tabId: string) => void;
  onToggleDrawerExpanded?: () => void;
  tabs: TerminalTabSession[];
  targets: TerminalTarget[];
}

export function AgentTerminalWorkspace({
  activeTabId,
  agentId,
  agentPlatform,
  drawerExpanded = false,
  drawerHeight = DEFAULT_DRAWER_HEIGHT,
  mode,
  onActiveTabChange,
  onAddTab,
  onCloseDrawer,
  onCloseTab,
  onConnectionChange,
  onDockToDrawer,
  onDrawerHeightChange,
  onExpandFullTab,
  onMinimizeDrawer,
  onReconnectTab,
  onToggleDrawerExpanded,
  tabs,
  targets,
}: AgentTerminalWorkspaceProps) {
  const platform = getAgentPlatformPresentation(agentPlatform);
  const panelRef = useRef<HTMLElement>(null);
  const fullScreenButtonRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const terminalHandles = useRef<Record<string, AgentTerminalHandle | null>>({});

  const [fullScreen, setFullScreen] = useState(false);
  const [fontSize, setFontSize] = useState<number>(() =>
    readStoredNumber(FONT_SIZE_KEY, DEFAULT_FONT_SIZE, MIN_FONT_SIZE, MAX_FONT_SIZE),
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchNoMatch, setSearchNoMatch] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];
  const activeHandle = () =>
    activeTab ? terminalHandles.current[activeTab.id] ?? null : null;

  useEffect(() => {
    let wasFullScreen = false;
    const handleFullScreenChange = () => {
      const isFullScreen = document.fullscreenElement === panelRef.current;
      setFullScreen(isFullScreen);
      if (wasFullScreen && !isFullScreen) {
        window.requestAnimationFrame(() => fullScreenButtonRef.current?.focus());
      }
      wasFullScreen = isFullScreen;
    };
    document.addEventListener("fullscreenchange", handleFullScreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", handleFullScreenChange);
  }, []);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!searchOpen) {
      activeHandle()?.clearSearch();
      setSearchNoMatch(false);
      return;
    }
    window.requestAnimationFrame(() => searchInputRef.current?.focus());
  }, [searchOpen]);

  const adjustFontSize = (delta: number) => {
    setFontSize((current) => {
      const next = Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, current + delta));
      writeStoredNumber(FONT_SIZE_KEY, next);
      return next;
    });
  };

  const toggleFullScreen = async () => {
    if (document.fullscreenElement === panelRef.current) {
      await document.exitFullscreen();
    } else {
      await panelRef.current?.requestFullscreen();
    }
  };

  const runSearch = (direction: "next" | "prev", query = searchQuery, caseSensitive = searchCaseSensitive) => {
    const handle = activeHandle();
    if (!handle) return;
    if (!query) {
      handle.clearSearch();
      setSearchNoMatch(false);
      return;
    }
    const found =
      direction === "next"
        ? handle.findNext(query, caseSensitive)
        : handle.findPrevious(query, caseSensitive);
    setSearchNoMatch(!found);
  };

  const startResizeDrag = (event: React.MouseEvent<HTMLDivElement>) => {
    if (mode !== "drawer" || !onDrawerHeightChange) return;
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = drawerExpanded
      ? Math.round(window.innerHeight * 0.8)
      : drawerHeight;
    if (drawerExpanded) onToggleDrawerExpanded?.();
    setDragging(true);

    const onMouseMove = (moveEvent: MouseEvent) => {
      const delta = startY - moveEvent.clientY;
      onDrawerHeightChange(startHeight + delta);
    };
    const onMouseUp = () => {
      setDragging(false);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const handleContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const menuWidth = 176;
    const menuHeight = 204;
    const x = Math.min(event.clientX, window.innerWidth - menuWidth - 8);
    const y = Math.min(event.clientY, window.innerHeight - menuHeight - 8);
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y) });
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) activeHandle()?.pasteText(text);
    } catch {
      // Clipboard read may be blocked by browser permissions.
    }
    activeHandle()?.focus();
  };

  if (!activeTab) return null;

  const isDrawer = mode === "drawer";
  const effectiveHeight =
    isDrawer && !fullScreen
      ? drawerExpanded
        ? "80dvh"
        : `${drawerHeight}px`
      : undefined;

  return (
    <section
      ref={panelRef}
      id={isDrawer ? "terminal-drawer" : "terminal"}
      aria-label={`${platform.name} terminal`}
      style={effectiveHeight ? { height: effectiveHeight } : undefined}
      className={cn(
        "flex flex-col overflow-hidden bg-[#0b0f0e] text-zinc-100",
        fullScreen
          ? "h-dvh w-dvw"
          : isDrawer
            ? "w-full border-t border-white/[0.12] shadow-[0_-12px_36px_rgb(0_0_0/0.45)]"
            : "h-[calc(100dvh-14.5rem)] min-h-[540px] rounded-lg border border-zinc-800/90 shadow-[0_1px_2px_rgb(0_0_0/0.16),0_16px_40px_rgb(0_0_0/0.12)]",
        dragging && "select-none",
      )}
    >
      {isDrawer && !fullScreen ? (
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="horizontal"
          aria-label="Resize terminal drawer"
          aria-valuenow={drawerHeight}
          onMouseDown={startResizeDrag}
          onDoubleClick={() => onToggleDrawerExpanded?.()}
          onKeyDown={(event) => {
            if (!onDrawerHeightChange) return;
            if (event.key === "ArrowUp") {
              event.preventDefault();
              onDrawerHeightChange(drawerHeight + 32);
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              onDrawerHeightChange(drawerHeight - 32);
            }
          }}
          className="group flex h-2 shrink-0 cursor-row-resize items-center justify-center bg-[#101513] transition-colors hover:bg-white/[0.06] focus-visible:bg-[#b9f45a]/20 focus-visible:outline-none"
        >
          <span
            aria-hidden="true"
            className="h-0.5 w-10 rounded-full bg-white/15 transition-colors group-hover:bg-[#b9f45a]/75"
          />
        </div>
      ) : null}

      <div
        role="toolbar"
        aria-label="Terminal workspace controls"
        className="flex h-10 shrink-0 items-center gap-1 border-b border-white/[0.08] bg-[#121715] px-2"
      >
        <div
          role="tablist"
          aria-label="Terminal sessions"
          className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab.id;
            const canClose = isDrawer || tabs.length > 1;
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                onClick={() => onActiveTabChange(tab.id)}
                onAuxClick={(event) => {
                  if (event.button === 1 && canClose) {
                    event.preventDefault();
                    onCloseTab(tab.id);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onActiveTabChange(tab.id);
                  }
                }}
                className={cn(
                  "group relative flex h-8 max-w-52 shrink-0 cursor-pointer items-center gap-2 rounded-t-sm px-2.5 text-xs transition-colors select-none focus-visible:ring-1 focus-visible:ring-[#b9f45a]/70 focus-visible:outline-none",
                  isActive
                    ? "bg-[#0b0f0e] text-zinc-100 after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[#b9f45a]"
                    : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200",
                )}
              >
                <StatusDot state={tab.connection.state} />
                <SquareTerminal
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-zinc-500"
                />
                <span className="truncate font-medium">{tab.title}</span>
                {canClose ? (
                  <button
                    type="button"
                    aria-label={`Close ${tab.title}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onCloseTab(tab.id);
                    }}
                    className={cn(
                      "ml-0.5 inline-flex size-4 items-center justify-center rounded-sm text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-100",
                      !isActive && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                    )}
                  >
                    <X className="size-3" />
                  </button>
                ) : null}
              </div>
            );
          })}

          {targets.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="New terminal tab"
                  className="ml-0.5 size-7 shrink-0 rounded-sm text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100"
                >
                  <Plus className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52">
                {targets.map((target) => (
                  <DropdownMenuItem
                    key={target.id}
                    onSelect={() => onAddTab(target.id)}
                  >
                    <SquareTerminal className="size-4" />
                    {targetLabel(target)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <ToolbarIconButton
              label="New terminal tab"
              onClick={() => onAddTab(targets[0]?.id)}
            >
              <Plus className="size-3.5" />
            </ToolbarIconButton>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5 border-l border-white/[0.08] pl-1.5">
          <span
            role="status"
            title={activeTab.connection.message}
            className="mr-1.5 hidden max-w-44 truncate text-[11px] text-zinc-400 lg:inline"
          >
            {activeTab.connection.message ?? statusLabels[activeTab.connection.state]}
          </span>

          {activeTab.connection.state === "closed" ||
          activeTab.connection.state === "error" ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onReconnectTab(activeTab.id)}
              className="mr-1 h-7 gap-1.5 rounded-sm px-2 text-xs text-amber-300 hover:bg-white/[0.08] hover:text-amber-200"
            >
              <RefreshCw className="size-3" />
              Reconnect
            </Button>
          ) : null}

          <ToolbarIconButton
            active={searchOpen}
            label="Find in terminal (Ctrl+F)"
            onClick={() => setSearchOpen((open) => !open)}
          >
            <Search className="size-3.5" />
          </ToolbarIconButton>

          <ToolbarIconButton
            label="Clear terminal (Ctrl+K)"
            onClick={() => {
              activeHandle()?.clear();
              activeHandle()?.focus();
            }}
          >
            <Eraser className="size-3.5" />
          </ToolbarIconButton>

          <div className="mx-0.5 flex items-center rounded-sm border border-white/[0.07] bg-white/[0.03]">
            <ToolbarIconButton
              disabled={fontSize <= MIN_FONT_SIZE}
              label="Decrease font size"
              onClick={() => adjustFontSize(-1)}
            >
              <Minus className="size-3" />
            </ToolbarIconButton>
            <span className="px-1 font-mono text-[10px] text-zinc-400 select-none">
              {fontSize}
            </span>
            <ToolbarIconButton
              disabled={fontSize >= MAX_FONT_SIZE}
              label="Increase font size"
              onClick={() => adjustFontSize(1)}
            >
              <Plus className="size-3" />
            </ToolbarIconButton>
          </div>

          {!isDrawer && onDockToDrawer ? (
            <ToolbarIconButton
              label="Dock to bottom drawer"
              onClick={onDockToDrawer}
            >
              <PanelBottom className="size-3.5" />
            </ToolbarIconButton>
          ) : null}

          {isDrawer && onToggleDrawerExpanded && !fullScreen ? (
            <ToolbarIconButton
              label={drawerExpanded ? "Restore drawer height" : "Expand drawer"}
              onClick={onToggleDrawerExpanded}
            >
              {drawerExpanded ? (
                <ChevronDown className="size-3.5" />
              ) : (
                <ChevronUp className="size-3.5" />
              )}
            </ToolbarIconButton>
          ) : null}

          {isDrawer && onExpandFullTab && !fullScreen ? (
            <ToolbarIconButton
              label="Open full terminal view"
              onClick={onExpandFullTab}
            >
              <SquareTerminal className="size-3.5" />
            </ToolbarIconButton>
          ) : null}

          <ToolbarIconButton
            buttonRef={fullScreenButtonRef}
            label={fullScreen ? "Exit full screen" : "Full screen"}
            onClick={() => void toggleFullScreen()}
          >
            {fullScreen ? (
              <Minimize2 className="size-3.5" />
            ) : (
              <Maximize2 className="size-3.5" />
            )}
          </ToolbarIconButton>

          {isDrawer && onMinimizeDrawer && !fullScreen ? (
            <ToolbarIconButton
              label="Minimize terminal drawer"
              onClick={onMinimizeDrawer}
            >
              <Minus className="size-3.5" />
            </ToolbarIconButton>
          ) : null}

          {isDrawer && onCloseDrawer && !fullScreen ? (
            <ToolbarIconButton
              label="Close terminal drawer"
              onClick={onCloseDrawer}
            >
              <X className="size-3.5" />
            </ToolbarIconButton>
          ) : null}
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0b0f0e]">
        {searchOpen ? (
          <div
            role="search"
            aria-label="Search terminal output"
            className="absolute top-2 right-3 z-20 flex items-center gap-1 rounded-md border border-white/15 bg-[#161c1a]/95 px-2 py-1 shadow-lg backdrop-blur-xs"
          >
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              placeholder="Find…"
              aria-label="Find in terminal"
              onChange={(event) => {
                const next = event.target.value;
                setSearchQuery(next);
                runSearch("next", next, searchCaseSensitive);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  runSearch(event.shiftKey ? "prev" : "next");
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setSearchOpen(false);
                  activeHandle()?.focus();
                }
              }}
              className={cn(
                "h-6 w-44 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none",
                searchNoMatch && searchQuery && "text-red-300",
              )}
            />
            <button
              type="button"
              aria-label="Match case"
              aria-pressed={searchCaseSensitive}
              onClick={() => {
                const next = !searchCaseSensitive;
                setSearchCaseSensitive(next);
                runSearch("next", searchQuery, next);
              }}
              className={cn(
                "rounded-sm px-1.5 py-0.5 font-mono text-[11px] transition-colors",
                searchCaseSensitive
                  ? "bg-[#b9f45a]/20 text-[#b9f45a]"
                  : "text-zinc-400 hover:bg-white/10 hover:text-zinc-200",
              )}
            >
              Aa
            </button>
            <button
              type="button"
              aria-label="Previous match"
              onClick={() => runSearch("prev")}
              className="inline-flex size-6 items-center justify-center rounded-sm text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            >
              <ArrowUp className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label="Next match"
              onClick={() => runSearch("next")}
              className="inline-flex size-6 items-center justify-center rounded-sm text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            >
              <ArrowDown className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label="Close search"
              onClick={() => {
                setSearchOpen(false);
                activeHandle()?.focus();
              }}
              className="inline-flex size-6 items-center justify-center rounded-sm text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}

        {tabs.map((tab) => {
          const isActive = tab.id === activeTab.id;
          const target =
            targets.find((item) => item.id === tab.targetId) ?? targets[0];
          if (!target) return null;
          return (
            <div
              key={tab.id}
              role="tabpanel"
              aria-label={tab.title}
              className={cn(
                "min-h-0 flex-1 flex-col",
                isActive ? "flex" : "hidden",
              )}
            >
              <AgentTerminal
                ref={(handle) => {
                  terminalHandles.current[tab.id] = handle;
                }}
                active={isActive}
                agentId={agentId}
                agentPlatform={agentPlatform}
                fontSize={fontSize}
                reconnectAttempt={tab.reconnectAttempt}
                sessionId={tab.id}
                targetId={target.id}
                targetLabel={targetLabel(target)}
                onConnectionChange={(snapshot) =>
                  onConnectionChange(tab.id, snapshot)
                }
                onContextMenu={handleContextMenu}
                onRequestSearch={() => setSearchOpen(true)}
              />
            </div>
          );
        })}

        {contextMenu ? (
          <div
            role="menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onMouseDown={(event) => event.stopPropagation()}
            className="fixed z-50 min-w-44 rounded-md border border-white/15 bg-[#161c1a] p-1 text-xs text-zinc-200 shadow-xl"
          >
            <button
              type="button"
              role="menuitem"
              disabled={!activeHandle()?.hasSelection()}
              onClick={() => {
                void activeHandle()?.copySelection();
                setContextMenu(null);
                activeHandle()?.focus();
              }}
              className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left hover:bg-white/10 disabled:opacity-40"
            >
              <ClipboardCopy className="size-3.5" /> Copy
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                void handlePaste();
              }}
              className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left hover:bg-white/10"
            >
              <ClipboardPaste className="size-3.5" /> Paste
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                activeHandle()?.selectAll();
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left hover:bg-white/10"
            >
              Select all
            </button>
            <div className="my-1 h-px bg-white/10" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                setSearchOpen(true);
              }}
              className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left hover:bg-white/10"
            >
              <Search className="size-3.5" /> Find…
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                activeHandle()?.clear();
                setContextMenu(null);
                activeHandle()?.focus();
              }}
              className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left hover:bg-white/10"
            >
              <Eraser className="size-3.5" /> Clear terminal
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onReconnectTab(activeTab.id);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left hover:bg-white/10"
            >
              <RefreshCw className="size-3.5" /> Reconnect
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function AgentTerminalDockBar({
  activeTabId,
  onAddTab,
  onCloseDrawer,
  onRestore,
  onSelectTab,
  tabs,
}: {
  activeTabId: string;
  onAddTab: () => void;
  onCloseDrawer: () => void;
  onRestore: () => void;
  onSelectTab: (tabId: string) => void;
  tabs: TerminalTabSession[];
}) {
  return (
    <div
      role="region"
      aria-label="Minimized terminal drawer"
      className="flex h-10 w-full items-center gap-2 border-t border-white/[0.12] bg-[#121715] px-3 text-xs text-zinc-200 shadow-[0_-8px_24px_rgb(0_0_0/0.35)]"
    >
      <button
        type="button"
        onClick={onRestore}
        className="flex items-center gap-2 font-medium text-zinc-200 hover:text-white focus-visible:underline focus-visible:outline-none"
      >
        <SquareTerminal className="size-3.5 text-[#b9f45a]" />
        <span>Terminal</span>
      </button>
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              onSelectTab(tab.id);
              onRestore();
            }}
            className={cn(
              "inline-flex h-7 max-w-44 shrink-0 items-center gap-1.5 rounded-sm px-2 text-xs transition-colors",
              tab.id === activeTabId
                ? "bg-white/[0.1] text-zinc-100"
                : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200",
            )}
          >
            <StatusDot state={tab.connection.state} />
            <span className="truncate">{tab.title}</span>
          </button>
        ))}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <ToolbarIconButton
          label="New terminal tab"
          onClick={() => {
            onAddTab();
            onRestore();
          }}
        >
          <Plus className="size-3.5" />
        </ToolbarIconButton>
        <ToolbarIconButton label="Restore terminal drawer" onClick={onRestore}>
          <ChevronUp className="size-3.5" />
        </ToolbarIconButton>
        <ToolbarIconButton label="Close terminal drawer" onClick={onCloseDrawer}>
          <X className="size-3.5" />
        </ToolbarIconButton>
      </div>
    </div>
  );
}
