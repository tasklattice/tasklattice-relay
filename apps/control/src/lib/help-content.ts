import adminEn from "../../../../docs/help/en-US/roles/admin.md?raw";
import reviewerEn from "../../../../docs/help/en-US/roles/reviewer.md?raw";
import auditorEn from "../../../../docs/help/en-US/roles/auditor.md?raw";
import developerEn from "../../../../docs/help/en-US/roles/developer.md?raw";
import userEn from "../../../../docs/help/en-US/roles/user.md?raw";
import maintenanceEn from "../../../../docs/help/en-US/operations/maintenance.md?raw";
import troubleshootingEn from "../../../../docs/help/en-US/operations/troubleshooting.md?raw";
import adminZh from "../../../../docs/help/zh-CN/roles/admin.md?raw";
import reviewerZh from "../../../../docs/help/zh-CN/roles/reviewer.md?raw";
import auditorZh from "../../../../docs/help/zh-CN/roles/auditor.md?raw";
import developerZh from "../../../../docs/help/zh-CN/roles/developer.md?raw";
import userZh from "../../../../docs/help/zh-CN/roles/user.md?raw";
import maintenanceZh from "../../../../docs/help/zh-CN/operations/maintenance.md?raw";
import troubleshootingZh from "../../../../docs/help/zh-CN/operations/troubleshooting.md?raw";
import adminZhTW from "../../../../docs/help/zh-TW/roles/admin.md?raw";
import reviewerZhTW from "../../../../docs/help/zh-TW/roles/reviewer.md?raw";
import auditorZhTW from "../../../../docs/help/zh-TW/roles/auditor.md?raw";
import developerZhTW from "../../../../docs/help/zh-TW/roles/developer.md?raw";
import userZhTW from "../../../../docs/help/zh-TW/roles/user.md?raw";
import maintenanceZhTW from "../../../../docs/help/zh-TW/operations/maintenance.md?raw";
import troubleshootingZhTW from "../../../../docs/help/zh-TW/operations/troubleshooting.md?raw";
import type { SupportedLanguage } from "@/i18n/config";

export const helpTopicIds = [
  "admin",
  "developer",
  "reviewer",
  "auditor",
  "user",
  "maintenance",
  "troubleshooting",
] as const;

export type HelpTopicId = (typeof helpTopicIds)[number];

const helpRoutes = [
  "/$projectId",
  "/$projectId/access-policies",
  "/$projectId/agent-garden",
  "/$projectId/audit-logs",
  "/$projectId/cost",
  "/$projectId/instances",
  "/$projectId/vector-databases",
  "/$projectId/mcp-servers",
  "/$projectId/memory",
  "/$projectId/requests",
  "/$projectId/requests/new",
  "/$projectId/runtime-policies",
  "/$projectId/setting",
  "/$projectId/skills",
  "/$projectId/traces",
] as const;

export type HelpRoute = (typeof helpRoutes)[number];

export interface HelpTopic {
  body: string;
  category: "operations" | "role";
  id: HelpTopicId;
  preview?: boolean;
}

export function isHelpTopicId(value: unknown): value is HelpTopicId {
  return typeof value === "string"
    && (helpTopicIds as readonly string[]).includes(value);
}

export function getHelpRoute(href: string | undefined): HelpRoute | null {
  if (!href?.startsWith("/__project__")) return null;
  const suffix = href.slice("/__project__".length);
  const route = `/$projectId${suffix}`;
  return (helpRoutes as readonly string[]).includes(route)
    ? route as HelpRoute
    : null;
}

const topicMetadata: Record<
  HelpTopicId,
  Omit<HelpTopic, "body">
> = {
  admin: { category: "role", id: "admin" },
  reviewer: { category: "role", id: "reviewer", preview: true },
  auditor: { category: "role", id: "auditor" },
  developer: { category: "role", id: "developer" },
  maintenance: { category: "operations", id: "maintenance" },
  troubleshooting: { category: "operations", id: "troubleshooting" },
  user: { category: "role", id: "user" },
};

const topicBodies: Record<
  SupportedLanguage,
  Record<HelpTopicId, string>
> = {
  "en-US": {
    admin: adminEn,
    reviewer: reviewerEn,
    auditor: auditorEn,
    developer: developerEn,
    maintenance: maintenanceEn,
    troubleshooting: troubleshootingEn,
    user: userEn,
  },
  "zh-CN": {
    admin: adminZh,
    reviewer: reviewerZh,
    auditor: auditorZh,
    developer: developerZh,
    maintenance: maintenanceZh,
    troubleshooting: troubleshootingZh,
    user: userZh,
  },
  "zh-TW": {
    admin: adminZhTW,
    reviewer: reviewerZhTW,
    auditor: auditorZhTW,
    developer: developerZhTW,
    maintenance: maintenanceZhTW,
    troubleshooting: troubleshootingZhTW,
    user: userZhTW,
  },
};

export interface HelpSection {
  id: string;
  title: string;
  depth: 2 | 3;
}

export interface ParsedHelpTopic extends HelpTopic {
  title: string;
  summary: string;
  contentBody: string;
  sections: HelpSection[];
}

export interface HelpSearchResult {
  topicId: HelpTopicId;
  category: HelpTopic["category"];
  topicTitle: string;
  sectionId?: string;
  title: string;
  snippet: string;
}

export function slugifyHelpHeading(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[`*_~[\]()]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return cleaned || "section";
}

export function parseHelpTopic(topic: HelpTopic): ParsedHelpTopic {
  const lines = topic.body.replace(/\r\n/g, "\n").split("\n");
  let title: string = topic.id;
  let summary = "";
  let contentStart = 0;

  let i = 0;
  while (i < lines.length && !lines[i]!.trim()) i += 1;
  if (i < lines.length && lines[i]!.startsWith("# ")) {
    title = lines[i]!.slice(2).trim();
    i += 1;
    while (i < lines.length && !lines[i]!.trim()) i += 1;
    const summaryLines: string[] = [];
    while (
      i < lines.length
      && lines[i]!.trim()
      && !lines[i]!.startsWith("#")
      && !lines[i]!.startsWith(">")
      && !lines[i]!.startsWith("-")
      && !lines[i]!.startsWith("*")
      && !/^\d+\.\s/.test(lines[i]!)
      && !lines[i]!.startsWith("```")
    ) {
      summaryLines.push(lines[i]!.trim());
      i += 1;
    }
    summary = summaryLines.join(" ");
    contentStart = i;
  }

  const contentLines = lines.slice(contentStart);
  const sections: HelpSection[] = [];
  const usedIds = new Map<string, number>();
  let inCodeFence = false;

  for (const line of contentLines) {
    if (line.trim().startsWith("```")) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;
    const match = /^(#{2,3})\s+(.+?)\s*$/.exec(line);
    if (!match) continue;
    const depth = match[1]!.length as 2 | 3;
    const headingTitle = match[2]!.replace(/\s+#+$/, "").trim();
    const baseId = slugifyHelpHeading(headingTitle);
    const seen = usedIds.get(baseId) ?? 0;
    usedIds.set(baseId, seen + 1);
    const id = seen === 0 ? baseId : `${baseId}-${seen + 1}`;
    sections.push({ id, title: headingTitle, depth });
  }

  return {
    ...topic,
    title,
    summary,
    contentBody: contentLines.join("\n").trim(),
    sections,
  };
}

export function searchHelpTopics(
  topics: readonly ParsedHelpTopic[],
  rawQuery: string,
): HelpSearchResult[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];
  const results: HelpSearchResult[] = [];
  for (const topic of topics) {
    if (
      topic.title.toLowerCase().includes(query)
      || topic.summary.toLowerCase().includes(query)
    ) {
      results.push({
        topicId: topic.id,
        category: topic.category,
        topicTitle: topic.title,
        title: topic.title,
        snippet: topic.summary.slice(0, 140),
      });
    }
    for (const section of topic.sections) {
      if (section.title.toLowerCase().includes(query)) {
        results.push({
          topicId: topic.id,
          category: topic.category,
          topicTitle: topic.title,
          sectionId: section.id,
          title: section.title,
          snippet: topic.title,
        });
      }
    }
    if (
      !results.some((r) => r.topicId === topic.id)
      && topic.contentBody.toLowerCase().includes(query)
    ) {
      const idx = topic.contentBody.toLowerCase().indexOf(query);
      const start = Math.max(0, idx - 40);
      const snippet = topic.contentBody
        .slice(start, start + 140)
        .replace(/[#*`>\n]+/g, " ")
        .trim();
      results.push({
        topicId: topic.id,
        category: topic.category,
        topicTitle: topic.title,
        title: topic.title,
        snippet,
      });
    }
  }
  return results.slice(0, 20);
}

export function getHelpTopics(
  language: SupportedLanguage,
): Record<HelpTopicId, HelpTopic> {
  return Object.fromEntries(
    helpTopicIds.map((topicId) => [
      topicId,
      { ...topicMetadata[topicId], body: topicBodies[language][topicId] },
    ]),
  ) as Record<HelpTopicId, HelpTopic>;
}
