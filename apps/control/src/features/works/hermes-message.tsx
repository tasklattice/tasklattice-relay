import { useRef, useState, type ReactNode } from "react";
import {
  Brain,
  Check,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  RotateCcw,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslation } from "react-i18next";
import { AgentPlatformIcon } from "@/components/agents/agent-platform-icon";
import {
  ThinkingBlock,
  ToolCallList,
  type AiMentionItem,
  type AiToolCall,
} from "@/components/ai-chat";
import { CopyButton } from "@/components/shared/copy-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import { cn } from "@/lib/utils";
import {
  hermesFileDownloadUrl,
  hermesFileInlineUrl,
  type HermesConversation,
  type HermesConversationFeedbackItem,
  type HermesMessage,
  type HermesUploadedAttachment,
} from "./personal-hermes-api";

export interface ConversationPage {
  conversations: HermesConversation[];
  nextOffset: number | null;
}

export interface TurnArtifacts {
  thinking: string;
  toolCalls: AiToolCall[];
}

export interface PendingTurn {
  conversationId: string | null;
  message: string;
  mentions: AiMentionItem[];
  attachments: HermesUploadedAttachment[];
  answer: string;
  thinking: string;
  toolCalls: AiToolCall[];
  working: boolean;
}

export type ChatNotice = "turnError" | "stopped" | "approvalRequired";

const hermesPlatform = getAgentPlatformPresentation("hermes");

export function groupConversationsByDate(list: readonly HermesConversation[]) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const startOfLast7Days = startOfToday - 7 * 86_400_000;

  const groups: Array<{ key: string; label: string; items: HermesConversation[] }> = [
    { key: "today", label: "Today", items: [] },
    { key: "yesterday", label: "Yesterday", items: [] },
    { key: "week", label: "Previous 7 Days", items: [] },
    { key: "older", label: "Older", items: [] },
  ];

  for (const item of list) {
    const ts = item.updatedAt ? Date.parse(item.updatedAt) : Number.NaN;
    if (Number.isNaN(ts) || ts >= startOfToday) {
      groups[0]!.items.push(item);
    } else if (ts >= startOfYesterday) {
      groups[1]!.items.push(item);
    } else if (ts >= startOfLast7Days) {
      groups[2]!.items.push(item);
    } else {
      groups[3]!.items.push(item);
    }
  }
  return groups.filter((group) => group.items.length > 0);
}

export function MarkdownPre({ children }: { children?: ReactNode }) {
  const preRef = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);

  async function copyCode() {
    const codeText = preRef.current?.textContent ?? "";
    if (!codeText) return;
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_500);
    } catch {
      // Ignore clipboard permission errors.
    }
  }

  return (
    <div className="group/code relative my-3">
      <button
        type="button"
        onClick={() => void copyCode()}
        aria-label="Copy code"
        className="absolute top-2 right-2 z-10 inline-flex h-6 items-center gap-1 rounded border border-border bg-card/90 px-2 text-[11px] text-muted-foreground opacity-0 shadow-2xs transition-opacity hover:text-foreground group-hover/code:opacity-100 focus-visible:opacity-100"
      >
        {copied ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>
      <pre ref={preRef}>{children}</pre>
    </div>
  );
}

export function isImageAttachment(file: { name: string; path: string; mimeType?: string | undefined }): boolean {
  const mime = (file.mimeType ?? "").toLowerCase();
  if (mime === "image/png" || mime === "image/jpeg" || mime === "image/jpg" || mime === "image/gif" || mime === "image/webp") {
    return true;
  }
  return /\.(png|jpe?g|gif|webp)$/i.test(file.path) || /\.(png|jpe?g|gif|webp)$/i.test(file.name);
}

export function extractSandboxPath(raw: string | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (value.startsWith("sandbox:")) value = value.slice("sandbox:".length);
  else if (value.startsWith("file://")) value = value.slice("file://".length);
  value = value.split(/[?#]/, 1)[0] ?? "";
  try {
    value = decodeURIComponent(value);
  } catch {
    // Keep raw path if percent-decoding fails.
  }
  if (!value || value.includes("..") || value.includes("\0")) return null;
  if (value.startsWith("/sandbox/workspace/") || value.startsWith("/sandbox/artifacts/")) {
    return value.replace(/\/+$/, "");
  }
  return null;
}

export function isSafeDataImageUrl(src: string | undefined): boolean {
  if (!src) return false;
  return /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(src.trim());
}

export function extractGeneratedWorkspaceFiles(markdown: string): Array<{ name: string; path: string }> {
  const matches = markdown.match(/\/sandbox\/workspace\/[A-Za-z0-9._/\-\u4e00-\u9fff]+\.[A-Za-z0-9]{1,10}/g);
  if (!matches) return [];
  const seen = new Set<string>();
  const results: Array<{ name: string; path: string }> = [];
  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?)'"`\]]+$/, "");
    if (!cleaned || cleaned.includes("..") || seen.has(cleaned)) continue;
    // Skip upload paths the user just sent; highlight workspace outputs.
    if (cleaned.startsWith("/sandbox/workspace/uploads/")) continue;
    seen.add(cleaned);
    const name = cleaned.split("/").pop() || cleaned;
    results.push({ name, path: cleaned });
    if (results.length >= 6) break;
  }
  return results;
}

export function parsePersistedUserMessage(content: string): {
  cleanText: string;
  parsedAttachments: HermesUploadedAttachment[];
} {
  let text = content;
  const parsedAttachments: HermesUploadedAttachment[] = [];
  const seenPaths = new Set<string>();

  const addAttachment = (name: string, path: string) => {
    const safe = extractSandboxPath(path);
    if (!safe || seenPaths.has(safe)) return;
    seenPaths.add(safe);
    parsedAttachments.push({
      name: name.trim() || safe.split("/").pop() || "file",
      path: safe,
      size: 0,
      mimeType: isImageAttachment({ name, path: safe }) ? "image/png" : "application/octet-stream",
    });
  };

  // Strip our leading "[Attached file(s): name (/sandbox/...). ...]" directive block.
  const leadingMatch = /^\[([\s\S]*?)\]\n\n([\s\S]*)$/.exec(text);
  if (leadingMatch && leadingMatch[1]?.includes("Attached file(s):")) {
    const directive = leadingMatch[1];
    const filePattern = /([^,[\]()\n]+?)\s*\((\/sandbox\/(?:workspace|artifacts)\/[^)\n]+)\)/g;
    for (const match of directive.matchAll(filePattern)) {
      if (match[1] && match[2]) {
        const cleanName = match[1].replace(/^.*Attached file\(s\):\s*/i, "").trim();
        addAttachment(cleanName, match[2]);
      }
    }
    text = leadingMatch[2] ?? text;
  }

  // Strip Hermes's appended "\n\n[Image attached at: /sandbox/...]\n[screenshot]" notes.
  text = text.replace(/\n*\[Image attached at:\s*(\/sandbox\/[^\]\n]+)\]\s*(?:\[screenshot\])?/g, (_full, path: string) => {
    addAttachment(path.split("/").pop() || "image", path);
    return "";
  });

  return { cleanText: text.trim() || content.trim(), parsedAttachments };
}

export const FEEDBACK_ISSUE_TAGS = [
  { id: "wrong_tool", label: "Wrong tool" },
  { id: "inaccurate", label: "Inaccurate" },
  { id: "format", label: "Format" },
  { id: "policy", label: "Policy / Scope" },
] as const;

export function Message({
  projectId,
  role,
  content,
  mentions,
  attachments,
  thinking,
  toolCalls,
  streaming,
  working,
  durableMemoryEnabled,
  feedback,
  feedbackSubmitting,
  onSubmitFeedback,
  onRegenerate,
}: Pick<HermesMessage, "role" | "content"> & {
  projectId: string;
  mentions?: readonly AiMentionItem[] | undefined;
  attachments?: readonly HermesUploadedAttachment[] | undefined;
  thinking?: string | undefined;
  toolCalls?: readonly AiToolCall[] | undefined;
  streaming?: boolean;
  working?: boolean;
  durableMemoryEnabled?: boolean | undefined;
  feedback?: HermesConversationFeedbackItem | undefined;
  feedbackSubmitting?: boolean | undefined;
  onSubmitFeedback?: ((payload: {
    rating: "up" | "down";
    tags?: string[];
    note?: string;
    syncToMemory?: boolean;
  }) => void) | undefined;
  onRegenerate?: (() => void) | undefined;
}) {
  const { t } = useTranslation("workPortal");
  const [downOpen, setDownOpen] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>(feedback?.tags ?? []);
  const [correctionNote, setCorrectionNote] = useState(feedback?.note ?? "");
  const [syncToMemory, setSyncToMemory] = useState(Boolean(durableMemoryEnabled));

  if (role === "user") {
    const parsed = attachments?.length
      ? { cleanText: content, parsedAttachments: [...attachments] }
      : parsePersistedUserMessage(content);
    const displayAttachments = parsed.parsedAttachments;
    const displayText = parsed.cleanText;

    return (
      <li className="group flex flex-col items-end gap-1.5">
        {((mentions && mentions.length > 0) || displayAttachments.length > 0) && (
          <div className="flex max-w-[78%] flex-wrap justify-end gap-1.5">
            {mentions?.map((item) => (
              <span
                key={`${item.kind}:${item.id}`}
                className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
              >
                @{item.label}
              </span>
            ))}
            {displayAttachments.map((file) => {
              const isImage = isImageAttachment(file);
              const downloadHref = hermesFileDownloadUrl(projectId, file.path);
              const inlineHref = hermesFileInlineUrl(projectId, file.path);
              return isImage ? (
                <a
                  key={file.path}
                  href={downloadHref}
                  download={file.name}
                  title={`Download ${file.name}`}
                  className="group/att relative overflow-hidden rounded-xl border border-border bg-card shadow-2xs transition-colors hover:border-primary/40"
                >
                  <img
                    src={inlineHref}
                    alt={file.name}
                    className="h-24 max-w-[14rem] object-cover"
                  />
                  <span className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-black/60 px-2 py-0.5 font-mono text-[10px] text-white opacity-0 transition-opacity group-hover/att:opacity-100">
                    <span className="truncate">{file.name}</span>
                    <Download className="size-2.5 shrink-0" />
                  </span>
                </a>
              ) : (
                <a
                  key={file.path}
                  href={downloadHref}
                  download={file.name}
                  title={`Download ${file.name}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 font-mono text-[11px] text-foreground shadow-2xs transition-colors hover:border-primary/40 hover:text-primary"
                >
                  <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="max-w-[14rem] truncate">{file.name}</span>
                  <Download className="size-3 shrink-0 text-muted-foreground" />
                </a>
              );
            })}
          </div>
        )}
        <div className="max-w-[78%] rounded-2xl rounded-br-sm border border-border/70 bg-muted/60 px-4 py-2.5 text-[0.9375rem] leading-relaxed text-foreground whitespace-pre-wrap [overflow-wrap:anywhere]">
          <span className="sr-only">{t("hermes.you")} </span>
          {displayText}
        </div>
        <div className="flex items-center gap-1 px-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <CopyButton text={displayText} label="Copy message" />
        </div>
      </li>
    );
  }

  const hasToolCalls = Boolean(toolCalls?.length);
  const showGenericWorking = streaming && !content && !hasToolCalls && !thinking;
  const generatedFiles = !streaming && content ? extractGeneratedWorkspaceFiles(content) : [];

  return (
    <li className="group flex items-start gap-3">
      <AgentPlatformIcon
        platform={hermesPlatform}
        className="mt-0.5 size-7 rounded-lg shadow-none"
        imageClassName="size-5"
      />
      <div className="min-w-0 flex-1 space-y-2.5">
        {thinking ? (
          <ThinkingBlock
            text={thinking}
            streaming={Boolean(streaming && !content)}
          />
        ) : null}

        {hasToolCalls && toolCalls ? <ToolCallList calls={toolCalls} /> : null}

        {content ? (
          <div className="hermes-markdown min-w-0">
            <span className="sr-only">Hermes </span>
            <ReactMarkdown
              skipHtml
              remarkPlugins={[remarkGfm]}
              components={{
                a: ({ node: _node, href, children, ...props }) => {
                  const sandboxPath = extractSandboxPath(href);
                  if (sandboxPath) {
                    const basename = sandboxPath.split("/").pop() || "download";
                    return (
                      <a
                        {...props}
                        href={hermesFileDownloadUrl(projectId, sandboxPath)}
                        download={basename}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-xs text-foreground no-underline transition-colors hover:border-primary/40 hover:text-primary"
                      >
                        <Download className="size-3 shrink-0" aria-hidden="true" />
                        <span>{children}</span>
                      </a>
                    );
                  }
                  return <a {...props} href={href} target="_blank" rel="noreferrer">{children}</a>;
                },
                img: ({ node: _node, src, alt }) => {
                  const sandboxPath = extractSandboxPath(src);
                  const safeSrc = isSafeDataImageUrl(src)
                    ? src!
                    : sandboxPath
                      ? hermesFileInlineUrl(projectId, sandboxPath)
                      : null;
                  if (!safeSrc) return null;
                  const downloadHref = sandboxPath
                    ? hermesFileDownloadUrl(projectId, sandboxPath)
                    : safeSrc;
                  const downloadName = sandboxPath
                    ? sandboxPath.split("/").pop() || "image.png"
                    : "hermes-image.png";
                  return (
                    <figure className="group/img relative my-3 inline-block max-w-full overflow-hidden rounded-xl border border-border bg-muted/20">
                      <img
                        src={safeSrc}
                        alt={alt || "Generated image"}
                        className="max-h-[420px] max-w-full object-contain"
                      />
                      <a
                        href={downloadHref}
                        download={downloadName}
                        title={`Download ${downloadName}`}
                        className="absolute top-2 right-2 inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card/90 px-2 text-[11px] font-medium text-foreground no-underline opacity-0 shadow-xs backdrop-blur-xs transition-opacity hover:border-primary/40 group-hover/img:opacity-100 focus-visible:opacity-100"
                      >
                        <Download className="size-3" />
                        <span>Download</span>
                      </a>
                    </figure>
                  );
                },
                pre: ({ node: _node, children }) => <MarkdownPre>{children}</MarkdownPre>,
              }}
            >
              {content}
            </ReactMarkdown>
            {streaming && !working && <span className="hermes-cursor" aria-hidden="true" />}
          </div>
        ) : null}

        {generatedFiles.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {generatedFiles.map((file) => {
              const isImg = isImageAttachment(file);
              return (
                <a
                  key={file.path}
                  href={hermesFileDownloadUrl(projectId, file.path)}
                  download={file.name}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground shadow-2xs transition-colors hover:border-primary/40 hover:bg-accent/50"
                >
                  {isImg ? (
                    <ImageIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  ) : (
                    <FileText className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  )}
                  <span className="max-w-[16rem] truncate font-mono text-[11px]">{file.name}</span>
                  <Download className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                </a>
              );
            })}
          </div>
        )}

        {showGenericWorking && (
          <div
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground shadow-2xs"
            role="status"
          >
            <LoaderCircle className="size-3.5 animate-spin text-primary" aria-hidden="true" />
            <span>{t(working ? "hermes.working" : "hermes.replying")}</span>
          </div>
        )}

        {!streaming && content && (
          <div className="space-y-2 pt-0.5">
            <div
              className={cn(
                "flex flex-wrap items-center gap-1 transition-opacity",
                feedback || downOpen
                  ? "opacity-100"
                  : "opacity-0 group-hover:opacity-100 focus-within:opacity-100",
              )}
            >
              <CopyButton text={content} label="Copy reply" />
              {onRegenerate && (
                <button
                  type="button"
                  onClick={onRegenerate}
                  aria-label="Regenerate reply"
                  title="Regenerate"
                  className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <RotateCcw className="size-3" />
                  <span>Retry</span>
                </button>
              )}
              {onSubmitFeedback && (
                <>
                  <button
                    type="button"
                    disabled={feedbackSubmitting}
                    aria-label="Good response"
                    aria-pressed={feedback?.rating === "up"}
                    title="Good response (capture ATIF positive trajectory)"
                    onClick={() => {
                      setDownOpen(false);
                      onSubmitFeedback({ rating: "up", syncToMemory: false });
                    }}
                    className={cn(
                      "inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50",
                      feedback?.rating === "up"
                        ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <ThumbsUp className="size-3" />
                  </button>
                  <button
                    type="button"
                    disabled={feedbackSubmitting}
                    aria-label="Needs improvement"
                    aria-pressed={feedback?.rating === "down" || downOpen}
                    title="Needs improvement (add correction & optionally save to Memory)"
                    onClick={() => {
                      setSelectedTags(feedback?.tags ?? []);
                      setCorrectionNote(feedback?.note ?? "");
                      setDownOpen((prev) => !prev);
                    }}
                    className={cn(
                      "inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50",
                      feedback?.rating === "down" || downOpen
                        ? "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <ThumbsDown className="size-3" />
                  </button>
                </>
              )}
              {feedback && !downOpen && (
                <span className="ml-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                  {feedback.syncedToMemory ? (
                    <>
                      <Brain className="size-3 text-primary" aria-hidden="true" />
                      <span>Saved · Synced to Memory</span>
                    </>
                  ) : (
                    <span>Saved · ATIF</span>
                  )}
                </span>
              )}
            </div>

            {downOpen && onSubmitFeedback && (
              <div className="max-w-xl space-y-2.5 rounded-xl border border-border bg-card p-3 shadow-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  {FEEDBACK_ISSUE_TAGS.map((tag) => {
                    const active = selectedTags.includes(tag.id);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        onClick={() =>
                          setSelectedTags((prev) =>
                            prev.includes(tag.id)
                              ? prev.filter((item) => item !== tag.id)
                              : [...prev, tag.id],
                          )
                        }
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-[11px] transition-colors",
                          active
                            ? "border-amber-500/40 bg-amber-500/12 font-medium text-amber-800 dark:text-amber-200"
                            : "border-border bg-muted/40 text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {tag.label}
                      </button>
                    );
                  })}
                </div>
                <Input
                  value={correctionNote}
                  onChange={(e) => setCorrectionNote(e.target.value)}
                  placeholder="What should Hermes do instead? (optional — used for Memory & DPO)"
                  className="h-8 text-xs"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {durableMemoryEnabled ? (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={syncToMemory}
                        onChange={(e) => setSyncToMemory(e.target.checked)}
                        className="size-3.5 rounded border-input accent-primary"
                      />
                      <span>Save correction to Memory</span>
                    </label>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Saved as ATIF v1.2 trajectory</span>
                  )}
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                      onClick={() => setDownOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 px-2.5 text-xs"
                      disabled={feedbackSubmitting}
                      onClick={() => {
                        onSubmitFeedback({
                          rating: "down",
                          tags: selectedTags,
                          note: correctionNote,
                          syncToMemory: Boolean(durableMemoryEnabled && syncToMemory),
                        });
                        setDownOpen(false);
                      }}
                    >
                      {feedbackSubmitting ? "Saving…" : "Submit"}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
