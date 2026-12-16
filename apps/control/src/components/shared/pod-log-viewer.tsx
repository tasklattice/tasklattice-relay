import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowDown,
  Check,
  Clock,
  Copy,
  Download,
  History,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Search,
  Sun,
  WrapText,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { splitPodLogLine } from "./pod-log-parser";

export type PodLogConnectionState = "connecting" | "connected" | "closed" | "error";

function formatCompactTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  const ms = String(date.getMilliseconds()).padStart(3, "0");
  return `${hh}:${mm}:${ss}.${ms}`;
}

function HighlightedStreamText({
  dark,
  query,
  text,
}: {
  dark: boolean;
  query: string;
  text: string;
}) {
  const needle = query.trim();
  if (!needle) return <>{text}</>;
  const lower = text.toLowerCase();
  const target = needle.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let matchIndex = lower.indexOf(target, cursor);
  let key = 0;
  while (matchIndex !== -1) {
    if (matchIndex > cursor) parts.push(text.slice(cursor, matchIndex));
    parts.push(
      <mark
        key={key++}
        className={cn(
          "rounded-[2px] px-0.5",
          dark ? "bg-amber-400/35 text-amber-100" : "bg-amber-300/70 text-zinc-950",
        )}
      >
        {text.slice(matchIndex, matchIndex + needle.length)}
      </mark>,
    );
    cursor = matchIndex + needle.length;
    matchIndex = lower.indexOf(target, cursor);
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}

function ToolbarToggle({
  active = false,
  disabled = false,
  label,
  onClick,
  children,
}: {
  active?: boolean;
  disabled?: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant={active ? "secondary" : "ghost"}
          aria-label={label}
          aria-pressed={active}
          disabled={disabled}
          className={cn(
            "size-7",
            active && "bg-primary/12 text-primary hover:bg-primary/18",
          )}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

export function PodLogViewer({
  container,
  containers,
  extraActions,
  initContainers = [],
  lines,
  onContainerChange,
  onPreviousChange,
  onReconnect,
  onTailLinesChange,
  podName,
  previous = false,
  state,
  statusMessage,
  streamLabel,
  tailLines = 500,
}: {
  container: string;
  containers: readonly string[];
  extraActions?: ReactNode;
  initContainers?: readonly string[];
  lines: readonly string[];
  onContainerChange?: (next: string) => void;
  onPreviousChange?: (next: boolean) => void;
  onReconnect?: () => void;
  onTailLinesChange?: (next: number) => void;
  podName: string;
  previous?: boolean;
  state: PodLogConnectionState;
  statusMessage: string;
  streamLabel?: string;
  tailLines?: number;
}) {
  const displayTarget = streamLabel || podName;
  const isInitContainer = initContainers.includes(container);
  const totalContainerCount = containers.length + initContainers.length;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  const [showTimestamps, setShowTimestamps] = useState(false);
  const [wrapLines, setWrapLines] = useState(true);
  const [darkCanvas, setDarkCanvas] = useState(true);
  const [fullScreen, setFullScreen] = useState(false);
  const [filter, setFilter] = useState("");
  const [copiedAll, setCopiedAll] = useState(false);

  useEffect(() => {
    if (!fullScreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullScreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fullScreen]);

  const parsedLines = useMemo(
    () => lines.map((line, index) => splitPodLogLine(line, index)),
    [lines],
  );

  const visibleLines = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return parsedLines;
    return parsedLines.filter((line) =>
      (showTimestamps ? line.raw : line.text).toLowerCase().includes(query),
    );
  }, [filter, parsedLines, showTimestamps]);

  const virtualizer = useVirtualizer({
    count: visibleLines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 20,
    overscan: 30,
  });

  useEffect(() => {
    if (!follow || visibleLines.length === 0) return;
    virtualizer.scrollToIndex(visibleLines.length - 1, { align: "end" });
  }, [follow, visibleLines.length, virtualizer]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 40;
    if (!nearBottom && follow) setFollow(false);
    else if (nearBottom && !follow) setFollow(true);
  };

  const handleCopyAll = async () => {
    try {
      const content = visibleLines
        .map((l) => (showTimestamps ? l.raw : l.text))
        .join("\n");
      await navigator.clipboard.writeText(content);
      setCopiedAll(true);
      window.setTimeout(() => setCopiedAll(false), 1_500);
    } catch {
      // Clipboard unavailable.
    }
  };

  const handleDownload = () => {
    const content = visibleLines
      .map((l) => (showTimestamps ? l.raw : l.text))
      .join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${podName}-${container}${previous ? "-previous" : ""}.log`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const statusDot =
    state === "connected"
      ? "bg-emerald-500"
      : state === "connecting"
        ? "bg-amber-400 animate-pulse"
        : state === "error"
          ? "bg-red-500"
          : "bg-zinc-400";

  return (
    <TooltipProvider delayDuration={180}>
      <div
        className={cn(
          "flex flex-col overflow-hidden rounded-lg border bg-card shadow-xs",
          fullScreen && "fixed inset-3 z-50 shadow-2xl",
        )}
      >
        {/* Argo CD-style compact control strip */}
        <div className="flex flex-wrap items-center gap-1.5 border-b bg-muted/30 px-3 py-1.5">
          {/* Stream playback & display toggles */}
          <div className="flex items-center gap-0.5">
            <ToolbarToggle
              active={follow}
              label={follow ? "Following stream (click to pause)" : "Paused (click to follow)"}
              onClick={() => {
                const next = !follow;
                setFollow(next);
                if (next && visibleLines.length > 0) {
                  virtualizer.scrollToIndex(visibleLines.length - 1, { align: "end" });
                }
              }}
            >
              {follow ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            </ToolbarToggle>

            <ToolbarToggle
              active={showTimestamps}
              label={showTimestamps ? "Hide timestamps" : "Show timestamps"}
              onClick={() => setShowTimestamps((v) => !v)}
            >
              <Clock className="size-3.5" />
            </ToolbarToggle>

            <ToolbarToggle
              active={wrapLines}
              label={wrapLines ? "Disable soft wrap" : "Enable soft wrap"}
              onClick={() => setWrapLines((v) => !v)}
            >
              <WrapText className="size-3.5" />
            </ToolbarToggle>

            {onPreviousChange ? (
              <ToolbarToggle
                active={previous}
                label={previous ? "Showing previous restart (click for current)" : "Show previous restart logs"}
                onClick={() => onPreviousChange(!previous)}
              >
                <History className="size-3.5" />
              </ToolbarToggle>
            ) : null}
          </div>

          <div className="mx-1 h-4 w-px bg-border" />

          {/* Container + Tail selectors */}
          {totalContainerCount > 1 && onContainerChange ? (
            <Select value={container} onValueChange={onContainerChange}>
              <SelectTrigger
                aria-label="Container"
                className="h-7 w-auto min-w-[8rem] bg-background px-2 font-mono text-xs"
              >
                <span className="inline-flex items-center gap-1.5">
                  {isInitContainer ? (
                    <span className="rounded bg-muted px-1 py-0.5 font-sans text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      init
                    </span>
                  ) : null}
                  <SelectValue />
                </span>
              </SelectTrigger>
              <SelectContent>
                {containers.length > 0 ? (
                  <SelectGroup>
                    <SelectLabel className="px-2 py-1 font-sans text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Containers
                    </SelectLabel>
                    {containers.map((name) => (
                      <SelectItem
                        key={name}
                        value={name}
                        className="min-h-8 py-1 font-mono text-xs"
                      >
                        {name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ) : null}
                {containers.length > 0 && initContainers.length > 0 ? (
                  <SelectSeparator />
                ) : null}
                {initContainers.length > 0 ? (
                  <SelectGroup>
                    <SelectLabel className="px-2 py-1 font-sans text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Init Containers
                    </SelectLabel>
                    {initContainers.map((name) => (
                      <SelectItem
                        key={name}
                        value={name}
                        className="min-h-8 py-1 font-mono text-xs"
                      >
                        {name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ) : null}
              </SelectContent>
            </Select>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-1.5 font-mono text-xs text-muted-foreground">
              {isInitContainer ? (
                <span className="rounded bg-muted px-1 py-0.5 font-sans text-[10px] font-medium uppercase tracking-wide">
                  init
                </span>
              ) : null}
              {container}
            </span>
          )}

          {onTailLinesChange ? (
            <Select
              value={String(tailLines)}
              onValueChange={(value) => onTailLinesChange(Number(value))}
            >
              <SelectTrigger
                aria-label="Tail lines"
                className="h-7 w-auto min-w-[5.5rem] bg-background px-2 font-mono text-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="100" className="font-mono text-xs">100 lines</SelectItem>
                <SelectItem value="500" className="font-mono text-xs">500 lines</SelectItem>
                <SelectItem value="1000" className="font-mono text-xs">1000 lines</SelectItem>
                <SelectItem value="2000" className="font-mono text-xs">2000 lines</SelectItem>
              </SelectContent>
            </Select>
          ) : null}

          {/* Inline stream filter */}
          <div className="relative ml-1 min-w-[11rem] flex-1 max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Filter…"
              aria-label="Filter logs"
              className="h-7 bg-background pr-7 pl-7 font-mono text-xs"
            />
            {filter ? (
              <button
                type="button"
                aria-label="Clear filter"
                onClick={() => setFilter("")}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            ) : null}
          </div>

          {/* Right utilities */}
          <div className="ml-auto flex items-center gap-0.5">
            <span
              role="status"
              className="mr-1.5 hidden items-center gap-1.5 font-mono text-[11px] text-muted-foreground xl:inline-flex"
            >
              <span className={cn("size-1.5 rounded-full", statusDot)} />
              <span>{displayTarget}</span>
              <span className="opacity-60">·</span>
              <span className="tabular-nums">
                {filter.trim() ? `${visibleLines.length}/${lines.length}` : lines.length}
              </span>
            </span>

            <ToolbarToggle
              label={darkCanvas ? "Switch to light log canvas" : "Switch to dark log canvas"}
              onClick={() => setDarkCanvas((v) => !v)}
            >
              {darkCanvas ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
            </ToolbarToggle>

            <ToolbarToggle
              disabled={!visibleLines.length}
              label={copiedAll ? "Copied!" : "Copy logs"}
              onClick={() => void handleCopyAll()}
            >
              {copiedAll ? (
                <Check className="size-3.5 text-emerald-500" />
              ) : (
                <Copy className="size-3.5" />
              )}
            </ToolbarToggle>

            <ToolbarToggle
              disabled={!visibleLines.length}
              label="Download .log"
              onClick={handleDownload}
            >
              <Download className="size-3.5" />
            </ToolbarToggle>

            <ToolbarToggle
              active={fullScreen}
              label={fullScreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
              onClick={() => setFullScreen((v) => !v)}
            >
              {fullScreen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
            </ToolbarToggle>

            {onReconnect ? (
              <ToolbarToggle label="Reconnect stream" onClick={onReconnect}>
                <RefreshCw className="size-3.5" />
              </ToolbarToggle>
            ) : null}

            {extraActions ? (
              <>
                <div className="mx-1 h-4 w-px bg-border" />
                {extraActions}
              </>
            ) : null}
          </div>
        </div>

        {/* Continuous borderless streaming log canvas (Argo CD feel) */}
        <div
          className={cn(
            "relative",
            fullScreen ? "min-h-0 flex-1" : "h-[38rem]",
            darkCanvas ? "bg-[#0d1117] text-[#e6edf3]" : "bg-white text-zinc-900",
          )}
        >
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            aria-label={`Live console log stream for ${displayTarget}`}
            style={{
              fontFamily:
                'ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
              fontVariantLigatures: "none",
              fontFeatureSettings: '"liga" 0, "calt" 0',
            }}
            className="h-full overflow-auto px-4 py-3 text-[12px] leading-[1.55] antialiased"
          >
            {visibleLines.length === 0 ? (
              <div
                className={cn(
                  "flex h-full items-center justify-center gap-2 text-xs",
                  darkCanvas ? "text-zinc-500" : "text-zinc-400",
                )}
              >
                {state === "connecting" ? (
                  <>
                    <Spinner className="size-3.5" />
                    <span>Connecting to {podName}/{container}…</span>
                  </>
                ) : filter.trim() ? (
                  <span>No lines match &ldquo;{filter.trim()}&rdquo;</span>
                ) : isInitContainer && state === "closed" ? (
                  <span>Init container &ldquo;{container}&rdquo; completed with no log output.</span>
                ) : (
                  <span>{statusMessage}</span>
                )}
              </div>
            ) : (
              <div
                style={{
                  height: `${virtualizer.getTotalSize()}px`,
                  width: "100%",
                  position: "relative",
                }}
              >
                {virtualizer.getVirtualItems().map((row) => {
                  const line = visibleLines[row.index]!;

                  return (
                    <div
                      key={row.key}
                      data-index={row.index}
                      ref={virtualizer.measureElement}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        transform: `translateY(${row.start}px)`,
                      }}
                      className={cn(
                        "rounded-[2px] px-1 -mx-1",
                        darkCanvas ? "hover:bg-white/[0.04]" : "hover:bg-zinc-900/[0.04]",
                        wrapLines ? "whitespace-pre-wrap break-all" : "whitespace-pre",
                      )}
                    >
                      {showTimestamps && line.timestamp ? (
                        <span
                          title={line.timestamp}
                          className={cn(
                            "mr-2.5 select-none tabular-nums",
                            darkCanvas ? "text-zinc-500" : "text-zinc-400",
                          )}
                        >
                          {formatCompactTimestamp(line.timestamp)}
                        </span>
                      ) : null}
                      <HighlightedStreamText
                        text={line.text}
                        query={filter}
                        dark={darkCanvas}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {!follow && visibleLines.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setFollow(true);
                virtualizer.scrollToIndex(visibleLines.length - 1, { align: "end" });
              }}
              className={cn(
                "absolute right-5 bottom-4 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-sans text-xs font-medium shadow-md transition-colors",
                darkCanvas
                  ? "border-white/15 bg-[#161b22] text-zinc-100 hover:bg-[#1f2630]"
                  : "border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50",
              )}
            >
              <ArrowDown className="size-3" />
              Follow
            </button>
          ) : null}
        </div>
      </div>
    </TooltipProvider>
  );
}
