import type { MemoryItem } from "@tali/contracts";
import { z } from "zod";
import { ProblemError } from "../http/problem-error";
import { errorResponse, jsonResponse } from "../http/responses";
import { ProjectService } from "../projects/project-service";
import { ProjectStore } from "../projects/project-store";
import { ProjectAgentRuntimeService } from "../runtime-bridge/project-agent-runtime-service";
import { getMemoryService } from "../services";
import { PersonalHermesService } from "./personal-hermes-service";

const settingsSchema = z.object({
  personaId: z.string().trim().min(1).max(64).nullable(),
  modelRoutingId: z.string().trim().min(1).max(160).nullable().optional(),
  memory: z.enum(["durable", "native"]).optional(),
}).strict();

type PersonalHermesOperation =
  | "status"
  | "start"
  | "settings"
  | "set-template"
  | "directory"
  | "memory"
  | "tools";

function summarizeMemoryItem(item: MemoryItem) {
  return {
    id: item.id,
    kind: item.kind,
    text: item.kind === "experience" ? (item.summary || item.title) : item.text,
    updatedAt: item.updatedAt,
  };
}

export async function handlePersonalHermes(request: Request, operation: PersonalHermesOperation) {
  try {
    const { projectId, userId, activeRole } = await new ProjectService().resolve(request);
    if (operation === "settings" || operation === "set-template") {
      if (activeRole !== "admin") {
        throw new ProblemError(403, "hermes_role_required", "Select the Project Administrator role.");
      }
    } else if (operation === "directory") {
      if (activeRole === "user") {
        throw new ProblemError(403, "hermes_role_required", "Select a Control Plane role.");
      }
    } else if (activeRole !== "user") {
      throw new ProblemError(403, "hermes_role_required", "Select the User role.");
    }

    const service = new PersonalHermesService(projectId);
    const headers = { "cache-control": "no-store" };
    switch (operation) {
      case "status": return jsonResponse(await service.status(userId), { headers });
      case "start": return jsonResponse(await service.start(userId), { headers });
      case "settings": return jsonResponse(await service.settings(), { headers });
      case "directory": return jsonResponse(await service.directory(), { headers });
      case "set-template": {
        const parsed = settingsSchema.parse(await request.json().catch(() => null));
        return jsonResponse(await service.saveConfig({
          personaId: parsed.personaId,
          ...(parsed.modelRoutingId !== undefined ? { modelRoutingId: parsed.modelRoutingId } : {}),
          ...(parsed.memory !== undefined ? { memory: parsed.memory } : {}),
        }), { headers });
      }
      case "memory": {
        const personal = await service.findPersonalInstance(userId);
        if (!personal || personal.agentPlatform !== "hermes") {
          throw new ProblemError(409, "hermes_not_ready", "Start your personal Hermes first.");
        }
        const rawQuery = new URL(request.url).searchParams.get("q")?.trim() ?? "";
        const query = rawQuery.slice(0, 400);
        if (!personal.durableMemoryId) {
          return jsonResponse({
            mode: "native" as const,
            instanceId: personal.id,
            instanceName: personal.name,
            memoryId: null,
            memoryName: null,
            status: null,
            counts: { total: 0, facts: 0, experiences: 0, insights: 0 },
            mentalModels: [],
            highlights: [],
            query: query || null,
          }, { headers });
        }

        const memoryId = personal.durableMemoryId;
        const memoryService = await getMemoryService(request);
        const [resource, mentalModels, recalledOrRecent] = await Promise.all([
          memoryService.getResource(memoryId).catch(() => null),
          memoryService.listMentalModels(memoryId).catch(() => []),
          query
            ? memoryService.recallInteractive({
              memoryId,
              query,
              maxItems: 8,
              budget: "low",
            }).then((result) => result.items.map(({ item, score }) => ({
              ...summarizeMemoryItem(item),
              score,
            }))).catch(() => [])
            : Promise.all([
              memoryService.listInsights({ memoryId, limit: 4, status: "active" }).catch(() => ({ items: [] })),
              memoryService.listFacts({ memoryId, limit: 4, status: "active" }).catch(() => ({ items: [] })),
              memoryService.listExperiences({ memoryId, limit: 3, status: "active" }).catch(() => ({ items: [] })),
            ]).then(([insights, facts, experiences]) => [
              ...insights.items,
              ...facts.items,
              ...experiences.items,
            ].slice(0, 8).map((item) => ({
              ...summarizeMemoryItem(item),
              score: null as number | null,
            }))),
        ]);

        const facts = resource?.counts?.facts ?? 0;
        const experiences = resource?.counts?.experiences ?? 0;
        const insights = resource?.counts?.insights ?? 0;

        return jsonResponse({
          mode: "durable" as const,
          instanceId: personal.id,
          instanceName: personal.name,
          memoryId,
          memoryName: resource?.displayName ?? `${personal.name} Memory`,
          status: resource?.status ?? "ready",
          counts: {
            total: facts + experiences + insights,
            facts,
            experiences,
            insights,
          },
          mentalModels: mentalModels.slice(0, 6).map((model) => ({
            id: model.id,
            name: model.name,
            content: model.content,
            sourceQuery: model.sourceQuery,
            lastRefreshedAt: model.lastRefreshedAt,
          })),
          highlights: recalledOrRecent,
          query: query || null,
        }, { headers });
      }
      case "tools": {
        const personal = await service.findPersonalInstance(userId);
        if (!personal || personal.agentPlatform !== "hermes") {
          throw new ProblemError(409, "hermes_not_ready", "Start your personal Hermes first.");
        }
        const boundSkillIds = new Set(personal.skillIds ?? []);
        const projectSkills = await new ProjectStore(projectId).listSkillDefinitions().catch(() => []);
        const skills = projectSkills
          .map((skill) => ({
            id: skill.id,
            name: skill.name,
            category: skill.category || "Skill",
            description: skill.description || "",
            bound: boundSkillIds.has(skill.id),
          }))
          .sort((left, right) => Number(right.bound) - Number(left.bound) || left.name.localeCompare(right.name));

        const a2aPeers = await new ProjectAgentRuntimeService(projectId)
          .listPeers(personal.id)
          .catch(() => []);
        const tools = [
          ...a2aPeers.map((peer) => ({
            id: peer.name,
            name: peer.name,
            category: "A2A Agent",
            description: peer.description || `Delegate task via A2A 1.0 to ${peer.name} (${peer.id}).`,
          })),
          ...(personal.durableMemoryId
            ? [{
              id: "memory",
              name: "Memory Recall",
              category: "Hindsight",
              description: "Recall facts, experiences, and mental models from your personal memory bank.",
            }]
            : []),
          {
            id: "terminal",
            name: "Sandbox Terminal",
            category: "Hermes Tool",
            description: "Run shell commands and scripts inside your isolated OpenShell sandbox.",
          },
          {
            id: "files",
            name: "Workspace Files",
            category: "Hermes Tool",
            description: "Read, inspect, and edit files in your personal sandbox workspace.",
          },
          {
            id: "web",
            name: "Web Research",
            category: "Hermes Tool",
            description: "Search and summarize documentation or external references.",
          },
        ];

        return jsonResponse({
          instanceId: personal.id,
          instanceName: personal.name,
          skills,
          tools,
        }, { headers });
      }
    }
  } catch (error) {
    return errorResponse(error);
  }
}
