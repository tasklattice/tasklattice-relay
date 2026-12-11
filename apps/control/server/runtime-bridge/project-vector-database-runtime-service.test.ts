import { describe, expect, it, vi } from "vitest";
import type {
  Instance,
  KnowledgeSourceDefinition,
  ModelDeployment,
  VectorDatabaseSearchResult,
} from "@tali/contracts";
import { ProjectVectorDatabaseRuntimeService } from "./project-vector-database-runtime-service";

const coordinator = {
  id: "coordinator-1",
  agentPlatform: "hermes",
} as Instance;

const registeredDatabase = {
  id: "papers",
  name: "Research Papers",
  description: "Project-scoped research papers.",
  topK: 8,
  status: "REGISTERED",
} as KnowledgeSourceDefinition;

const unavailableDatabase = {
  ...registeredDatabase,
  id: "offline",
  name: "Offline Database",
  status: "UNAVAILABLE",
} as KnowledgeSourceDefinition;

const embeddingModel = {
  modelType: "text-embedding",
  status: "VALIDATED",
} as ModelDeployment;

function service(input: {
  agent?: Instance | null;
  databases?: KnowledgeSourceDefinition[];
  embeddingReady?: boolean;
  searchResult?: VectorDatabaseSearchResult;
} = {}) {
  const databases = input.databases ?? [registeredDatabase, unavailableDatabase];
  const store = {
    get: vi.fn(async () => input.agent === undefined ? coordinator : input.agent ?? undefined),
    getKnowledgeSourceDefinition: vi.fn(async (id: string) =>
      databases.find((database) => database.id === id)),
    listKnowledgeSourceDefinitions: vi.fn(async () => databases),
    listModelDeployments: vi.fn(async () =>
      input.embeddingReady === false ? [] : [embeddingModel]),
  };
  const catalog = {
    searchVectorDatabase: vi.fn(async () => input.searchResult ?? ({
      query: "multi-agent teams",
      durationMs: 12,
      results: [{
        id: "chunk-1",
        chunkId: "chunk-1",
        documentId: "document-1",
        content: "The paper reports a coordination penalty.",
        filename: "paper.pdf",
        directoryPath: "/Research",
        score: 0.91,
        pageNumber: 4,
        chunkIndex: 3,
        sectionPath: ["Results"],
        attributes: { internal: "not exposed to the runtime" },
      }],
    })),
  };
  return {
    catalog,
    store,
    runtime: new ProjectVectorDatabaseRuntimeService("proj1", {
      catalog,
      store,
    }),
  };
}

describe("ProjectVectorDatabaseRuntimeService", () => {
  it("lists the current registered Project Vector Databases without provider secrets", async () => {
    const { runtime } = service();
    await expect(runtime.list(coordinator.id)).resolves.toEqual([{
      id: "papers",
      name: "Research Papers",
      description: "Project-scoped research papers.",
      topK: 8,
    }]);
  });

  it("searches a Project Vector Database and returns citation-safe chunks", async () => {
    const { catalog, runtime } = service();
    await expect(runtime.search(coordinator.id, "papers", {
      query: "multi-agent teams",
      topK: 5,
    })).resolves.toEqual({
      query: "multi-agent teams",
      durationMs: 12,
      results: [{
        id: "chunk-1",
        content: "The paper reports a coordination penalty.",
        filename: "paper.pdf",
        score: 0.91,
        pageNumber: 4,
        sectionPath: ["Results"],
      }],
    });
    expect(catalog.searchVectorDatabase).toHaveBeenCalledWith("papers", {
      query: "multi-agent teams",
      topK: 5,
    });
  });

  it("rejects unavailable databases", async () => {
    const { runtime } = service();
    await expect(runtime.search(coordinator.id, "offline", {
      query: "test",
      topK: 8,
    })).rejects.toThrow("not found or is unavailable");
  });

  it("discovers registered Project Vector Databases for Codex", async () => {
    const { runtime } = service({
      agent: { ...coordinator, agentPlatform: "codex" },
    });
    await expect(runtime.list(coordinator.id)).resolves.toEqual([
      expect.objectContaining({ id: registeredDatabase.id }),
    ]);
  });

  it("returns an empty registry for native Hermes startup without an embedding model", async () => {
    const { runtime, store } = service({ embeddingReady: false });

    await expect(runtime.list(coordinator.id)).resolves.toEqual([]);
    expect(store.listKnowledgeSourceDefinitions).not.toHaveBeenCalled();
  });

  it("discovers databases when an embedding model becomes available after startup", async () => {
    const { runtime, store } = service({ embeddingReady: false });
    await expect(runtime.list(coordinator.id)).resolves.toEqual([]);
    store.listModelDeployments.mockResolvedValue([embeddingModel]);
    await expect(runtime.list(coordinator.id)).resolves.toEqual([
      expect.objectContaining({ id: registeredDatabase.id }),
    ]);
  });

  it("still validates the coordinator without an embedding model", async () => {
    const { runtime } = service({
      embeddingReady: false,
      agent: null,
    });
    await expect(runtime.list(coordinator.id)).rejects.toThrow(
      "Coordinator Instance was not found.",
    );
  });

  it("blocks retrieval without a Project embedding model", async () => {
    const { runtime, catalog } = service({ embeddingReady: false });
    await expect(runtime.search(coordinator.id, "papers", {
      query: "test",
      topK: 8,
    })).rejects.toThrow("require a validated text embedding model");
    expect(catalog.searchVectorDatabase).not.toHaveBeenCalled();
  });
});
