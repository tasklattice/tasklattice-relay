import { isValidElement, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Copy,
  Search,
  SquareTerminal,
  X,
} from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import { useTranslation } from "react-i18next";
import { useAccessContext } from "@/components/auth/access-context-provider";
import { BrandLogo } from "@/components/brand/brand-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useProject } from "@/hooks/use-project";
import {
  defaultLanguage,
  LANGUAGE_COOKIE_NAME,
  normalizeLanguage,
  type SupportedLanguage,
} from "@/i18n/config";
import {
  getHelpRoute,
  getHelpTopics,
  helpTopicIds,
  isHelpTopicId,
  parseHelpTopic,
  searchHelpTopics,
  slugifyHelpHeading,
  type HelpSection,
  type HelpTopicId,
  type ParsedHelpTopic,
} from "@/lib/help-content";
import { cn } from "@/lib/utils";

interface DocumentSearch {
  topic?: HelpTopicId;
}

export const Route = createFileRoute("/document")({
  validateSearch: (search: Record<string, unknown>): DocumentSearch =>
    isHelpTopicId(search.topic) ? { topic: search.topic } : {},
  component: DocumentPage,
});

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return extractText(node.props.children);
  return "";
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const preRef = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    const text = preRef.current?.textContent ?? "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_500);
    } catch {
      // Clipboard unavailable.
    }
  };

  return (
    <div className="my-4 overflow-hidden rounded-lg border border-border bg-muted/40">
      <div className="flex items-center justify-between border-b border-border/80 bg-muted/60 px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <SquareTerminal className="size-3.5" />
          shell
        </span>
        <button
          type="button"
          onClick={() => void copy()}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-background hover:text-foreground"
        >
          {copied ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre ref={preRef} className="overflow-x-auto p-3.5 font-mono text-xs leading-6 text-foreground">
        {children}
      </pre>
    </div>
  );
}

function MarkdownDocument({
  body,
  projectId,
}: {
  body: string;
  projectId: string | null;
}) {
  const usedIds = new Map<string, number>();
  const resolveHeadingId = (children: ReactNode) => {
    const base = slugifyHelpHeading(extractText(children));
    const count = usedIds.get(base) ?? 0;
    usedIds.set(base, count + 1);
    return count === 0 ? base : `${base}-${count + 1}`;
  };

  const components: Components = {
    h2: ({ children }) => {
      const id = resolveHeadingId(children);
      return (
        <h2
          id={id}
          className="mt-8 scroll-mt-24 border-t border-border pt-6 text-xl font-semibold tracking-tight text-foreground first:mt-0 first:border-0 first:pt-0"
        >
          {children}
        </h2>
      );
    },
    h3: ({ children }) => {
      const id = resolveHeadingId(children);
      return (
        <h3
          id={id}
          className="mt-6 scroll-mt-24 text-base font-semibold text-foreground"
        >
          {children}
        </h3>
      );
    },
    p: ({ children }) => (
      <p className="mt-3 text-sm leading-7 text-foreground/85">{children}</p>
    ),
    ol: ({ children }) => (
      <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-7 text-foreground/85 marker:font-mono marker:text-muted-foreground">
        {children}
      </ol>
    ),
    ul: ({ children }) => (
      <ul className="mt-4 list-disc space-y-2.5 pl-5 text-sm leading-7 text-foreground/85 marker:text-muted-foreground">
        {children}
      </ul>
    ),
    li: ({ children }) => <li className="pl-1">{children}</li>,
    strong: ({ children }) => (
      <strong className="font-semibold text-foreground">{children}</strong>
    ),
    a: ({ children, href }) => {
      const route = getHelpRoute(href);
      const className =
        "inline-flex items-center gap-1 font-medium text-primary underline decoration-primary/35 underline-offset-4 hover:decoration-primary focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30";
      if (route && projectId) {
        return (
          <Link className={className} to={route} params={{ projectId }}>
            {children}
            <ArrowRight className="size-3.5 shrink-0" />
          </Link>
        );
      }
      if (route) {
        return (
          <Link className={className} to="/">
            {children}
            <ArrowRight className="size-3.5 shrink-0" />
          </Link>
        );
      }
      return (
        <a className={className} href={href} rel="noreferrer" target="_blank">
          {children}
        </a>
      );
    },
    blockquote: ({ children }) => (
      <blockquote className="my-5 border-l-2 border-primary bg-primary/5 px-4 py-2 text-muted-foreground [&>p]:my-1">
        {children}
      </blockquote>
    ),
    pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
    code: ({ children, className }) =>
      className ? (
        <code className={cn("font-mono", className)}>{children}</code>
      ) : (
        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em] text-foreground">
          {children}
        </code>
      ),
    table: ({ children }) => (
      <div className="my-4 overflow-x-auto">
        <table className="w-full border-collapse border border-border text-left text-sm">
          {children}
        </table>
      </div>
    ),
    th: ({ children }) => (
      <th className="border border-border bg-muted/50 px-3 py-2 font-semibold text-foreground">
        {children}
      </th>
    ),
    td: ({ children }) => (
      <td className="border border-border px-3 py-2 align-top text-foreground/85">
        {children}
      </td>
    ),
  };

  return (
    <div className="mt-8">
      <ReactMarkdown components={components} skipHtml>
        {body}
      </ReactMarkdown>
    </div>
  );
}

function OnThisPage({
  sections,
  activeAnchor,
  label,
  onSelectAnchor,
}: {
  sections: readonly HelpSection[];
  activeAnchor: string;
  label: string;
  onSelectAnchor: (id: string) => void;
}) {
  if (!sections.length) return null;

  return (
    <nav aria-label={label} className="min-w-0">
      <p className="mb-3 px-3 text-[11px] font-semibold uppercase tracking-wide text-foreground">
        {label}
      </p>
      <ul className="space-y-0.5 border-l border-border/70">
        {sections.map((section) => {
          const active = activeAnchor === section.id;
          return (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                aria-current={active ? "location" : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  onSelectAnchor(section.id);
                }}
                className={cn(
                  "-ml-px block border-l-2 py-1.5 text-[13px] leading-5 transition-colors hover:bg-muted/40 hover:text-foreground",
                  section.depth === 3 ? "pl-6 pr-3 text-xs" : "px-3",
                  active
                    ? "border-primary bg-primary/5 font-medium text-primary"
                    : "border-transparent text-muted-foreground",
                )}
              >
                {section.title}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function DocumentPage() {
  const { i18n, t } = useTranslation("help");
  const language: SupportedLanguage =
    normalizeLanguage(i18n.resolvedLanguage ?? i18n.language) ?? defaultLanguage;
  const isZh = language.startsWith("zh");
  const { currentProject } = useProject();
  const { active: accessContext } = useAccessContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const resolvedProjectId =
    currentProject?.id
    ?? (accessContext?.level === "project" ? accessContext.resourceId : null);

  const rawTopics = useMemo(() => getHelpTopics(language), [language]);
  const parsedTopicsMap = useMemo(
    () =>
      Object.fromEntries(
        helpTopicIds.map((id) => [id, parseHelpTopic(rawTopics[id])]),
      ) as Record<HelpTopicId, ParsedHelpTopic>,
    [rawTopics],
  );
  const orderedTopics = useMemo(
    () => helpTopicIds.map((id) => parsedTopicsMap[id]),
    [parsedTopicsMap],
  );

  const roleTopicId = currentProject?.activeRole ?? "admin";
  const selectedTopicId: HelpTopicId = search.topic ?? roleTopicId;
  const activeDocument = parsedTopicsMap[selectedTopicId];
  const activeIndex = orderedTopics.findIndex((doc) => doc.id === activeDocument.id);
  const previous = activeIndex > 0 ? orderedTopics[activeIndex - 1] : undefined;
  const next = activeIndex >= 0 && activeIndex < orderedTopics.length - 1 ? orderedTopics[activeIndex + 1] : undefined;

  const categories = useMemo(
    () => [
      {
        id: "role" as const,
        title: t("navigation.userGuides"),
        articles: orderedTopics.filter((doc) => doc.category === "role"),
      },
      {
        id: "operations" as const,
        title: t("navigation.operations"),
        articles: orderedTopics.filter((doc) => doc.category === "operations"),
      },
    ],
    [orderedTopics, t],
  );

  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({
    role: true,
    operations: true,
  });
  const [query, setQuery] = useState("");
  const [activeAnchor, setActiveAnchor] = useState<string>(
    () => activeDocument.sections[0]?.id ?? "",
  );
  const mobileContentsRef = useRef<HTMLDetailsElement>(null);

  const searchResults = useMemo(
    () => searchHelpTopics(orderedTopics, query),
    [orderedTopics, query],
  );
  const searching = Boolean(query.trim());

  const labels = {
    document: isZh ? "文档中心" : "Documentation",
    backToPortal: isZh ? "返回控制台" : "Back to Portal",
    contents: isZh ? "目录" : "Contents",
    onThisPage: isZh ? "本页目录" : "On this page",
    searchPlaceholder: isZh ? "搜索文档…" : "Search documentation…",
    searchResults: isZh ? "搜索结果" : "Search results",
    noResults: isZh ? "未找到匹配的文档内容" : "No matching documentation found",
    previous: isZh ? "上一篇" : "Previous",
    next: isZh ? "下一篇" : "Next",
  };

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${activeDocument.title} · TaskLattice Relay ${labels.document}`;
    return () => {
      document.title = previousTitle;
    };
  }, [activeDocument.title, labels.document]);

  useEffect(() => {
    setActiveAnchor(activeDocument.sections[0]?.id ?? "");
  }, [activeDocument]);

  useEffect(() => {
    if (!activeDocument.sections.length) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let current = activeDocument.sections[0]!.id;
        for (const section of activeDocument.sections) {
          const el = document.getElementById(section.id);
          if (el && el.getBoundingClientRect().top <= 140) {
            current = section.id;
          } else {
            break;
          }
        }
        setActiveAnchor((prev) => (prev === current ? prev : current));
      });
    };
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      cancelAnimationFrame(frame);
    };
  }, [activeDocument]);

  const scrollToAnchor = (id: string) => {
    setActiveAnchor(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      window.history.replaceState(null, "", `#${encodeURIComponent(id)}`);
    }
  };

  const selectTopic = (topicId: HelpTopicId, sectionId?: string) => {
    if (mobileContentsRef.current) mobileContentsRef.current.open = false;
    void navigate({ search: { topic: topicId } }).then(() => {
      if (sectionId) {
        requestAnimationFrame(() => scrollToAnchor(sectionId));
      } else {
        window.scrollTo({ top: 0, behavior: "instant" });
      }
    });
  };

  const handleLanguageChange = (nextLang: SupportedLanguage) => {
    document.cookie = `${LANGUAGE_COOKIE_NAME}=${encodeURIComponent(nextLang)}; Path=/; Max-Age=31536000; SameSite=Lax`;
    void i18n.changeLanguage(nextLang);
  };

  const backHref =
    accessContext?.target
    ?? (resolvedProjectId ? `/${encodeURIComponent(resolvedProjectId)}` : "/");

  const renderDirectory = () => (
    <>
      <label className="relative block shrink-0">
        <span className="sr-only">{labels.searchPlaceholder}</span>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={labels.searchPlaceholder}
          className="h-10 bg-card pr-9 pl-9 text-sm [&::-webkit-search-cancel-button]:appearance-none"
        />
        {searching ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Clear search"
            className="absolute top-0 right-0 size-10"
            onClick={() => setQuery("")}
          >
            <X className="size-4" />
          </Button>
        ) : null}
      </label>

      <div className="mt-4 min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {searching ? (
          <div>
            <p role="status" className="px-2 py-1.5 text-xs text-muted-foreground">
              {labels.searchResults} ({searchResults.length})
            </p>
            {searchResults.length === 0 ? (
              <p className="px-2 py-4 text-xs text-muted-foreground">{labels.noResults}</p>
            ) : (
              <ul className="space-y-1">
                {searchResults.map((result, idx) => (
                  <li key={`${result.topicId}-${result.sectionId ?? idx}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        selectTopic(result.topicId, result.sectionId);
                      }}
                      className="block w-full rounded-md p-2 text-left transition-colors hover:bg-muted/60"
                    >
                      <span className="block text-[11px] text-muted-foreground">
                        {result.category === "role" ? t("navigation.userGuides") : t("navigation.operations")} / {result.topicTitle}
                      </span>
                      <span className="mt-0.5 block text-sm font-medium text-primary">
                        {result.title}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <nav aria-label={labels.contents} className="space-y-2 pb-6">
            {categories.map((category) => {
              const expanded = expandedCategories[category.id] !== false;
              const hasActive = category.articles.some((a) => a.id === activeDocument.id);
              return (
                <div key={category.id} className="border-b border-border/60 pb-2 last:border-0">
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() =>
                      setExpandedCategories((prev) => ({ ...prev, [category.id]: !expanded }))
                    }
                    className={cn(
                      "flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-3 py-1.5 text-left text-sm font-semibold transition-colors hover:bg-muted/60",
                      hasActive ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    <span>{category.title}</span>
                    <ChevronRight
                      aria-hidden="true"
                      className={cn("size-4 shrink-0 transition-transform", expanded && "rotate-90")}
                    />
                  </button>
                  {expanded ? (
                    <div className="mt-1 space-y-0.5 pl-2">
                      {category.articles.map((article) => {
                        const active = activeDocument.id === article.id;
                        return (
                          <button
                            key={article.id}
                            type="button"
                            aria-current={active ? "page" : undefined}
                            onClick={() => selectTopic(article.id)}
                            className={cn(
                              "flex min-h-10 w-full items-center justify-between gap-2 rounded-md border-l-2 px-3 py-1.5 text-left text-[13px] leading-5 transition-colors hover:bg-muted/50 hover:text-foreground",
                              active
                                ? "border-primary bg-primary/5 font-medium text-primary"
                                : "border-transparent text-muted-foreground",
                            )}
                          >
                            <span className="truncate">{t(`topics.${article.id}`)}</span>
                            {currentProject?.activeRole && article.id === roleTopicId ? (
                              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                                {t("currentRole")}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </nav>
        )}
      </div>
    </>
  );

  return (
    <div className="min-h-dvh bg-background">
      {/* Standalone Top Header (TaskLattice Guard Document Layout) */}
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
        <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-4 px-4 py-2 sm:px-6 lg:px-8">
          <Link
            to="/document"
            className="flex min-h-11 items-center gap-3 rounded-md text-sm font-semibold focus-visible:outline-primary"
          >
            <BrandLogo />
            <span className="h-5 w-px bg-border" aria-hidden="true" />
            <span className="font-normal text-muted-foreground">{labels.document}</span>
          </Link>

          <div className="flex items-center gap-3">
            <Select
              value={language}
              onValueChange={(value) => handleLanguageChange(value as SupportedLanguage)}
            >
              <SelectTrigger aria-label="Language" className="h-9 w-36 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="zh-CN">简体中文</SelectItem>
                <SelectItem value="zh-TW">繁體中文</SelectItem>
                <SelectItem value="en-US">English</SelectItem>
              </SelectContent>
            </Select>

            <a
              href={backHref}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-primary"
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              <span>{labels.backToPortal}</span>
            </a>
          </div>
        </div>
      </header>

      {/* 3-Column Documentation Body */}
      <section className="min-w-0 lg:grid lg:grid-cols-[18rem_minmax(0,1fr)] lg:items-start">
        <aside className="sticky top-16 hidden h-[calc(100dvh-4rem)] min-h-0 flex-col border-r border-border bg-sidebar px-4 py-6 lg:flex">
          <p className="mb-3 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {labels.contents}
          </p>
          {renderDirectory()}
        </aside>

        <div className="min-w-0 px-4 py-6 sm:px-6 lg:px-10 xl:px-12">
          <div className="mx-auto grid w-full max-w-[84rem] xl:grid-cols-[minmax(0,1fr)_clamp(15rem,18vw,18rem)] xl:items-start xl:gap-10">
            <div className="min-w-0">
              <details
                ref={mobileContentsRef}
                className="mb-5 rounded-lg border border-border bg-card px-3 lg:hidden"
              >
                <summary className="flex min-h-11 cursor-pointer items-center py-2.5 text-sm font-medium">
                  {labels.contents} · {t(`topics.${activeDocument.id}`)}
                </summary>
                <div className="flex max-h-[60dvh] flex-col pb-3">{renderDirectory()}</div>
              </details>

              <article id={activeDocument.id} className="min-w-0 outline-none">
                <header className="border-b border-border pb-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-medium text-primary">
                      {activeDocument.category === "role"
                        ? t("navigation.userGuides")
                        : t("navigation.operations")}
                    </p>
                    {currentProject?.activeRole && activeDocument.id === roleTopicId ? (
                      <Badge variant="outline" className="h-5 text-[10px]">
                        {t("currentRole")}
                      </Badge>
                    ) : null}
                    {activeDocument.preview ? (
                      <Badge
                        variant="outline"
                        className="h-5 border-amber-500/35 text-[10px] text-amber-700 dark:text-amber-300"
                      >
                        {t("preview")}
                      </Badge>
                    ) : null}
                  </div>
                  <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-foreground">
                    {activeDocument.title}
                  </h1>
                  {activeDocument.summary ? (
                    <p className="mt-3 max-w-3xl text-sm leading-7 text-muted-foreground">
                      {activeDocument.summary}
                    </p>
                  ) : null}
                </header>

                <MarkdownDocument
                  key={`${language}:${activeDocument.id}`}
                  body={activeDocument.contentBody}
                  projectId={resolvedProjectId}
                />
              </article>

              <nav
                aria-label="Article navigation"
                className="mt-14 grid gap-3 border-t border-border pt-6 sm:grid-cols-2"
              >
                {previous ? (
                  <button
                    type="button"
                    onClick={() => selectTopic(previous.id)}
                    className="rounded-lg border border-border bg-card p-4 text-left text-sm transition-colors hover:border-primary/40 hover:bg-primary/5"
                  >
                    <span className="block text-xs text-muted-foreground">
                      ← {labels.previous}
                    </span>
                    <span className="mt-1 block font-medium text-foreground">
                      {previous.title}
                    </span>
                  </button>
                ) : (
                  <span />
                )}
                {next ? (
                  <button
                    type="button"
                    onClick={() => selectTopic(next.id)}
                    className="rounded-lg border border-border bg-card p-4 text-right text-sm transition-colors hover:border-primary/40 hover:bg-primary/5"
                  >
                    <span className="block text-xs text-muted-foreground">
                      {labels.next} →
                    </span>
                    <span className="mt-1 block font-medium text-foreground">
                      {next.title}
                    </span>
                  </button>
                ) : null}
              </nav>
            </div>

            <aside
              className="sticky top-24 hidden max-h-[calc(100dvh-7rem)] overflow-y-auto xl:block"
              aria-label={labels.onThisPage}
            >
              <OnThisPage
                sections={activeDocument.sections}
                activeAnchor={activeAnchor}
                label={labels.onThisPage}
                onSelectAnchor={scrollToAnchor}
              />
            </aside>
          </div>
        </div>
      </section>
    </div>
  );
}
