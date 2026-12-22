import { requireAuth, unauthorizedResponse } from "../../infra/auth/auth";
import { errorResponse, jsonResponse } from "../../infra/http/responses";
import { ProjectService } from "../projects/project-service";
import { ProjectStore } from "../projects/project-store";
import {
  DeveloperEvaluationService,
  type EvalCase,
  parseHarborOrAtifImport,
} from "./evaluation-service";
import { createDatasetSchema, updateDatasetSchema, runEvalSchema } from "./evaluation-schemas";

const noStore = { "cache-control": "no-store" };

export async function handleDeveloperEvaluations(
  request: Request,
  operation:
    | "listDatasets"
    | "createDataset"
    | "updateDataset"
    | "deleteDataset"
    | "listRuns"
    | "runEval"
    | "exportRun",
  params?: Record<string, string | undefined>,
) {
  let session;
  try {
    session = await requireAuth(request);
  } catch (error) {
    return unauthorizedResponse(error);
  }

  try {
    const { projectId } = await new ProjectService().resolve(request);
    const service = new DeveloperEvaluationService();

    if (operation === "listDatasets") {
      const url = new URL(request.url);
      const agentId = url.searchParams.get("agentId")?.trim() || null;
      const store = new ProjectStore(projectId);
      const [datasets, approvedTrajectories, routings, personas] = await Promise.all([
        service.listDatasets(projectId, agentId),
        service.listApprovedTrajectories(projectId),
        store.listModelRoutings().catch(() => []),
        store.listAgentSpecializations().catch(() => []),
      ]);
      return jsonResponse({
        datasets,
        approvedTrajectories,
        modelRoutings: routings
          .filter((r) => r.status === "READY")
          .map((r) => ({
            id: r.id,
            name: r.name,
            mode: r.routingPolicy.mode,
            isDefault: r.isDefault,
          })),
        personas: personas.map((p) => ({
          id: p.id,
          name: p.name,
          roleLabel: p.roleLabel,
          systemPrompt: p.systemPrompt ?? "",
        })),
      }, { headers: noStore });
    }

    if (operation === "createDataset") {
      const input = createDatasetSchema.parse(await request.json().catch(() => null));
      let cases: EvalCase[] = (input.cases ?? []).map((c, idx) => ({
        id: c.id || `case_${idx + 1}`,
        title: c.title,
        prompt: c.prompt,
        ...(c.contextMemories?.length ? { contextMemories: c.contextMemories } : {}),
        expectedCriteria: c.expectedCriteria,
        ...(c.mustInclude?.length ? { mustInclude: c.mustInclude } : {}),
        ...(c.mustNotInclude?.length ? { mustNotInclude: c.mustNotInclude } : {}),
        ...(c.sourceTrajectoryId ? { sourceTrajectoryId: c.sourceTrajectoryId } : {}),
      }));
      let source = input.source ?? "manual";
      if (input.importText?.trim()) {
        const imported = parseHarborOrAtifImport(input.importText);
        if (!imported.length) {
          return jsonResponse(
            { detail: "No valid Harbor, ATIF v1.2, or DPO cases found in the imported payload." },
            { status: 400 },
          );
        }
        cases = [...cases, ...imported].slice(0, 50);
        if (source === "manual") source = "harbor";
      }
      const created = await service.createDataset({
        projectId,
        ownerUserId: session.user.id,
        agentId: input.agentId,
        name: input.name,
        description: input.description,
        source,
        cases,
      });
      return jsonResponse(created, { status: 201, headers: noStore });
    }

    if (operation === "updateDataset" || operation === "deleteDataset") {
      const datasetId = decodeURIComponent(params?.datasetId ?? "").trim();
      if (!datasetId) return jsonResponse({ detail: "Dataset ID is required." }, { status: 400 });
      if (operation === "deleteDataset") {
        await service.deleteDataset(projectId, datasetId);
        return jsonResponse({ id: datasetId, deleted: true }, { headers: noStore });
      }
      const patch = updateDatasetSchema.parse(await request.json().catch(() => null));
      const updated = await service.updateDataset(projectId, datasetId, {
        name: patch.name,
        description: patch.description,
        cases: patch.cases?.map((c, idx) => ({
          id: c.id || `case_${idx + 1}`,
          title: c.title,
          prompt: c.prompt,
          ...(c.contextMemories?.length ? { contextMemories: c.contextMemories } : {}),
          expectedCriteria: c.expectedCriteria,
          ...(c.mustInclude?.length ? { mustInclude: c.mustInclude } : {}),
          ...(c.mustNotInclude?.length ? { mustNotInclude: c.mustNotInclude } : {}),
          ...(c.sourceTrajectoryId ? { sourceTrajectoryId: c.sourceTrajectoryId } : {}),
        })),
      });
      return jsonResponse(updated, { headers: noStore });
    }

    if (operation === "listRuns") {
      const url = new URL(request.url);
      const datasetId = url.searchParams.get("datasetId")?.trim() || null;
      const runs = await service.listRuns(projectId, datasetId);
      return jsonResponse({ runs }, { headers: noStore });
    }

    if (operation === "runEval") {
      const input = runEvalSchema.parse(await request.json().catch(() => null));
      const run = await service.runEvaluation({
        projectId,
        ownerUserId: session.user.id,
        datasetId: input.datasetId,
        agentId: input.agentId,
        targetName: input.targetName,
        systemPrompt: input.systemPrompt,
        modelRoutingId: input.modelRoutingId,
        judgeRoutingId: input.judgeRoutingId,
        enableJudge: input.enableJudge,
      });
      return jsonResponse(run, { status: 201, headers: noStore });
    }

    const runId = decodeURIComponent(params?.runId ?? "").trim();
    if (!runId) return jsonResponse({ detail: "Run ID is required." }, { status: 400 });
    const exported = await service.exportRunAtif(projectId, runId);
    return new Response(exported.body, {
      status: 200,
      headers: {
        ...noStore,
        "content-type": "application/x-ndjson; charset=utf-8",
        "content-disposition": `attachment; filename="${exported.filename}"`,
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    return error instanceof Response ? error : errorResponse(error);
  }
}
