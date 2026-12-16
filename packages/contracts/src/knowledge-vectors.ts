import { z } from "zod";
import {
  K8S_DNS_LABEL_MAX_LENGTH,
  createK8sResourceNameSchema,
} from "./k8s-name.js";
import { optionalMcpSecretReferenceSchema } from "./shared-schemas.js";

export const vectorDatabaseFormLimits = {
  name: { min: 3, max: 120 },
  description: { min: 10, max: 500 },
  vectorStoreId: { min: 1, max: 240 },
  topK: { min: 1, max: 50 },
  providerField: { min: 1, max: 240 },
  credentialReference: { max: 500 },
} as const;

export const vectorDatabaseDescriptionLimits = vectorDatabaseFormLimits.description;

export const vectorDatabaseDescriptionSchema = z.string().trim()
  .min(
    vectorDatabaseDescriptionLimits.min,
    `Enter at least ${vectorDatabaseDescriptionLimits.min} characters.`,
  )
  .max(
    vectorDatabaseDescriptionLimits.max,
    `Use no more than ${vectorDatabaseDescriptionLimits.max} characters.`,
  );

const knowledgeSourceDefinitionBaseSchema = z.object({
  id: z.string().trim().min(1).max(160),
  name: z.string().trim()
    .min(
      vectorDatabaseFormLimits.name.min,
      `Enter at least ${vectorDatabaseFormLimits.name.min} characters.`,
    )
    .max(
      vectorDatabaseFormLimits.name.max,
      `Use no more than ${vectorDatabaseFormLimits.name.max} characters.`,
    ),
  description: vectorDatabaseDescriptionSchema,
  vectorStoreId: z.string().trim()
    .min(vectorDatabaseFormLimits.vectorStoreId.min, "Vector Database ID is required.")
    .max(
      vectorDatabaseFormLimits.vectorStoreId.max,
      `Use no more than ${vectorDatabaseFormLimits.vectorStoreId.max} characters.`,
    ),
  provider: z.enum(["openai", "azure", "bedrock", "vertex_ai", "pg_vector", "postgresql", "elasticsearch"]),
  apiBase: z.string().trim().url("Enter a valid provider API URL.").optional(),
  embeddingModelDeploymentId: z.string().uuid("Select a valid embedding model.").optional(),
  embeddingModel: z.string().trim()
    .min(vectorDatabaseFormLimits.providerField.min)
    .max(vectorDatabaseFormLimits.providerField.max)
    .optional(),
  embeddingDimensions: z.number().int().min(1).max(16_000).optional(),
  semanticField: z.string().trim()
    .min(vectorDatabaseFormLimits.providerField.min, "Elasticsearch semantic_text field is required.")
    .max(
      vectorDatabaseFormLimits.providerField.max,
      `Use no more than ${vectorDatabaseFormLimits.providerField.max} characters.`,
    )
    .optional(),
  contentField: z.string().trim()
    .min(vectorDatabaseFormLimits.providerField.min, "Elasticsearch content field is required.")
    .max(
      vectorDatabaseFormLimits.providerField.max,
      `Use no more than ${vectorDatabaseFormLimits.providerField.max} characters.`,
    )
    .optional(),
  credentialReference: optionalMcpSecretReferenceSchema.default(""),
  status: z.enum(["REGISTERED", "UNAVAILABLE"]),
  lastReconciliationError: z.string().max(4_000).nullable(),
  topK: z.number({ error: "Enter a whole number from 1 to 50." })
    .int("Enter a whole number.")
    .min(
      vectorDatabaseFormLimits.topK.min,
      `Enter a value of at least ${vectorDatabaseFormLimits.topK.min}.`,
    )
    .max(
      vectorDatabaseFormLimits.topK.max,
      `Enter a value no greater than ${vectorDatabaseFormLimits.topK.max}.`,
    ),
}).strict();

function validateKnowledgeSourceProvider(
  source: {
    provider: "openai" | "azure" | "bedrock" | "vertex_ai" | "pg_vector" | "postgresql" | "elasticsearch";
    apiBase?: string | undefined;
    embeddingModelDeploymentId?: string | undefined;
    embeddingModel?: string | undefined;
    embeddingDimensions?: number | undefined;
    semanticField?: string | undefined;
    contentField?: string | undefined;
    credentialReference: string;
  },
  context: z.RefinementCtx,
): void {
  if (source.provider === "pg_vector") {
    if (!source.apiBase) {
      context.addIssue({
        code: "custom",
        path: ["apiBase"],
        message: "PGVector connector API base is required.",
      });
    }
    if (!source.credentialReference) {
      context.addIssue({
        code: "custom",
        path: ["credentialReference"],
        message: "PGVector connector credential is required.",
      });
    }
  }
  if (source.provider === "postgresql") {
    if (!source.embeddingModelDeploymentId && !source.embeddingModel) {
      context.addIssue({
        code: "custom",
        path: ["embeddingModelDeploymentId"],
        message: "A validated embedding model is required for PostgreSQL vector storage.",
      });
    }
    if (!source.embeddingModelDeploymentId && !source.embeddingDimensions) {
      context.addIssue({
        code: "custom",
        path: ["embeddingDimensions"],
        message: "Embedding dimensions are required for PostgreSQL vector storage.",
      });
    }
  } else if (source.embeddingModelDeploymentId) {
    context.addIssue({
      code: "custom",
      path: ["embeddingModelDeploymentId"],
      message: "Project embedding model selection is available only for built-in PostgreSQL storage.",
    });
  }
  if (source.provider === "elasticsearch") {
    for (const [path, value, message] of [
      ["apiBase", source.apiBase, "Elasticsearch URL is required."],
      ["semanticField", source.semanticField, "Elasticsearch semantic_text field is required."],
      ["contentField", source.contentField, "Elasticsearch content field is required."],
      ["credentialReference", source.credentialReference, "Elasticsearch credential is required."],
    ] as const) {
      if (!value) context.addIssue({ code: "custom", path: [path], message });
    }
  }
}

export const knowledgeSourceDefinitionSchema = knowledgeSourceDefinitionBaseSchema
  .superRefine(validateKnowledgeSourceProvider);

export const createKnowledgeSourceDefinitionSchema = knowledgeSourceDefinitionBaseSchema
  .omit({
    id: true,
    status: true,
    lastReconciliationError: true,
  })
  .extend({
    name: createK8sResourceNameSchema(3, K8S_DNS_LABEL_MAX_LENGTH),
  })
  .superRefine(validateKnowledgeSourceProvider);
export const updateKnowledgeSourceDefinitionSchema = createKnowledgeSourceDefinitionSchema;

export const knowledgeVectorChunkInputSchema = z.object({
  id: z.string().trim().min(1).max(240),
  content: z.string().trim().min(1).max(50_000),
  filename: z.string().trim().min(1).max(500).optional(),
  attributes: z.record(z.string().trim().min(1).max(240), z.unknown()).default({}),
}).strict();

export const upsertKnowledgeVectorChunksSchema = z.object({
  chunks: z.array(knowledgeVectorChunkInputSchema).min(1).max(128),
}).strict();

export const knowledgeVectorChunkMutationResultSchema = z.object({
  upserted: z.number().int().min(0),
}).strict().meta({ id: "KnowledgeVectorChunkMutationResult" });

// Vector Databases are the product-facing resource. The existing knowledge
// source definition remains the internal LiteLLM attachment representation so
// Agent runtime contracts do not leak provider-specific storage details.
export const vectorDatabaseDefinitionSchema = knowledgeSourceDefinitionSchema
  .meta({ id: "VectorDatabaseDefinition" });
export const createVectorDatabaseDefinitionSchema = createKnowledgeSourceDefinitionSchema
  .meta({ id: "CreateVectorDatabaseDefinition" });
export const updateVectorDatabaseDefinitionSchema = updateKnowledgeSourceDefinitionSchema
  .meta({ id: "UpdateVectorDatabaseDefinition" });
export const vectorChunkInputSchema = knowledgeVectorChunkInputSchema
  .meta({ id: "VectorChunkInput" });
export const upsertVectorChunksSchema = upsertKnowledgeVectorChunksSchema
  .meta({ id: "UpsertVectorChunks" });
export const vectorChunkMutationResultSchema = knowledgeVectorChunkMutationResultSchema
  .meta({ id: "VectorChunkMutationResult" });

export const vectorDocumentStatuses = [
  "QUEUED",
  "PARSING",
  "EMBEDDING",
  "READY",
  "FAILED",
] as const;

export const vectorMetadataTypes = ["string", "number", "boolean", "date"] as const;
export const vectorMetadataKeySchema = z.string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/, "Use lowercase letters, numbers, and underscores; start with a letter.");
export const vectorMetadataValueSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("string"), value: z.string().max(2_000) }).strict(),
  z.object({ type: z.literal("number"), value: z.number().finite() }).strict(),
  z.object({ type: z.literal("boolean"), value: z.boolean() }).strict(),
  z.object({ type: z.literal("date"), value: z.iso.date() }).strict(),
]);
export const vectorCustomMetadataSchema = z.record(
  vectorMetadataKeySchema,
  vectorMetadataValueSchema,
).superRefine((metadata, context) => {
  if (Object.keys(metadata).length > 32) {
    context.addIssue({
      code: "custom",
      message: "A Vector Document supports at most 32 custom metadata fields.",
    });
  }
}).meta({ id: "VectorCustomMetadata" });
export const vectorMetadataFieldSchema = z.object({
  key: vectorMetadataKeySchema,
  type: z.enum(vectorMetadataTypes),
  documentCount: z.number().int().min(1),
}).strict().meta({ id: "VectorMetadataField" });

export const vectorDocumentSchema = z.object({
  id: z.string().trim().min(1).max(160),
  databaseId: z.string().trim().min(1).max(160),
  folderId: z.string().uuid().nullable(),
  filename: z.string().trim().min(1).max(500),
  directoryPath: z.string().trim().startsWith("/").max(2_000),
  mediaType: z.string().trim().min(1).max(160),
  byteSize: z.number().int().min(1),
  contentHash: z.string().trim().min(1).max(160),
  status: z.enum(vectorDocumentStatuses),
  activeRevision: z.number().int().min(1),
  pageCount: z.number().int().min(0),
  chunkCount: z.number().int().min(0),
  ocrPageCount: z.number().int().min(0),
  parser: z.literal("docling"),
  uploadedBy: z.string().trim().min(1).nullable(),
  customMetadata: vectorCustomMetadataSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  error: z.string().max(4_000).nullable(),
}).strict().meta({ id: "VectorDocument" });

export const vectorFolderSchema = z.object({
  id: z.string().uuid(),
  databaseId: z.string().trim().min(1).max(160),
  parentId: z.string().uuid().nullable(),
  name: z.string().trim().min(1).max(240),
  path: z.string().trim().startsWith("/").max(2_000),
  directChildCount: z.number().int().min(0),
  totalFileCount: z.number().int().min(0),
  totalVectorCount: z.number().int().min(0),
  processingFileCount: z.number().int().min(0),
  failedFileCount: z.number().int().min(0),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
}).strict().meta({ id: "VectorFolder" });

export const createVectorFolderSchema = z.object({
  name: z.string().trim().min(1).max(240),
  parentId: z.string().uuid().nullable().default(null),
}).strict().meta({ id: "CreateVectorFolder" });

export const updateVectorFolderSchema = vectorFolderSchema
  .pick({ name: true, parentId: true })
  .partial()
  .strict()
  .refine((input) => input.name !== undefined || input.parentId !== undefined, {
    message: "Rename or move information is required.",
  })
  .meta({ id: "UpdateVectorFolder" });

export const updateVectorDocumentSchema = vectorDocumentSchema
  .pick({ filename: true, folderId: true, customMetadata: true })
  .partial()
  .strict()
  .refine((input) => input.filename !== undefined || input.folderId !== undefined || input.customMetadata !== undefined, {
    message: "File metadata or location information is required.",
  })
  .meta({ id: "UpdateVectorDocument" });

export const vectorDeletionImpactSchema = z.object({
  fileCount: z.number().int().min(0),
  vectorCount: z.number().int().min(0),
  processingFileCount: z.number().int().min(0),
  failedFileCount: z.number().int().min(0),
}).strict().meta({ id: "VectorDeletionImpact" });

export const vectorDocumentChunkSchema = z.object({
  id: z.string().trim().min(1).max(240),
  content: z.string(),
  pageNumber: z.number().int().min(1).nullable(),
  chunkIndex: z.number().int().min(0),
  tokenCount: z.number().int().min(0),
  sectionPath: z.array(z.string().max(500)).max(32),
  label: z.string().trim().max(120).nullable(),
  attributes: z.record(z.string(), z.unknown()),
}).strict().meta({ id: "VectorDocumentChunk" });

export const vectorDocumentDetailSchema = vectorDocumentSchema.extend({
  previewText: z.string(),
  previewTruncated: z.boolean(),
}).strict().meta({ id: "VectorDocumentDetail" });

export const vectorDocumentChunksSchema = z.object({
  chunks: z.array(vectorDocumentChunkSchema),
  total: z.number().int().min(0),
  truncated: z.boolean(),
}).strict().meta({ id: "VectorDocumentChunks" });

export const vectorIngestionJobSchema = z.object({
  id: z.string().uuid(),
  databaseId: z.string().trim().min(1).max(160),
  documentId: z.string().trim().min(1).max(160),
  revision: z.number().int().min(1),
  status: z.enum(["QUEUED", "RUNNING", "COMPLETED", "FAILED"]),
  phase: z.enum(["QUEUED", "PARSING", "EMBEDDING", "FINALIZING", "COMPLETED", "FAILED"]),
  progress: z.number().int().min(0).max(100),
  attempts: z.number().int().min(0),
  error: z.string().max(4_000).nullable(),
  createdAt: z.string().datetime(),
  startedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
  updatedAt: z.string().datetime(),
}).strict().meta({ id: "VectorIngestionJob" });

export const vectorDatabaseStatsSchema = z.object({
  documentCount: z.number().int().min(0),
  readyDocumentCount: z.number().int().min(0),
  chunkCount: z.number().int().min(0),
  failedDocumentCount: z.number().int().min(0),
  processingDocumentCount: z.number().int().min(0),
}).strict().meta({ id: "VectorDatabaseStats" });

export const vectorDatabaseOverviewSchema = z.object({
  database: vectorDatabaseDefinitionSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  stats: vectorDatabaseStatsSchema,
  metadataSchema: z.array(vectorMetadataFieldSchema),
  folders: z.array(vectorFolderSchema),
  documents: z.array(vectorDocumentSchema),
  jobs: z.array(vectorIngestionJobSchema),
}).strict().meta({ id: "VectorDatabaseOverview" });

export const vectorDatabaseSearchInputSchema = z.object({
  query: z.string().trim().min(1).max(8_000),
  topK: z.number().int().min(1).max(50).default(8),
  folderId: z.string().uuid().nullable().optional(),
  metadataFilters: z.array(z.object({
    key: vectorMetadataKeySchema,
    operator: z.enum(["eq", "ne", "gt", "gte", "lt", "lte"]),
    value: vectorMetadataValueSchema,
  }).strict().superRefine((filter, context) => {
    if ((filter.value.type === "string" || filter.value.type === "boolean")
      && filter.operator !== "eq" && filter.operator !== "ne") {
      context.addIssue({
        code: "custom",
        path: ["operator"],
        message: `${filter.value.type} metadata supports only equals and does not equal.`,
      });
    }
  })).max(8).optional(),
}).strict().meta({ id: "VectorDatabaseSearchInput" });

export const vectorDatabaseSearchResultSchema = z.object({
  query: z.string(),
  durationMs: z.number().int().min(0),
  results: z.array(z.object({
    id: z.string(),
    chunkId: z.string(),
    documentId: z.string().nullable(),
    content: z.string(),
    filename: z.string(),
    directoryPath: z.string().startsWith("/"),
    score: z.number(),
    pageNumber: z.number().int().min(1).nullable(),
    chunkIndex: z.number().int().min(0).nullable(),
    sectionPath: z.array(z.string()),
    attributes: z.record(z.string(), z.unknown()),
  }).strict()),
}).strict().meta({ id: "VectorDatabaseSearchResult" });

export type KnowledgeSourceDefinition = z.infer<typeof knowledgeSourceDefinitionSchema>;
export type CreateKnowledgeSourceDefinitionInput = z.infer<typeof createKnowledgeSourceDefinitionSchema>;
export type UpdateKnowledgeSourceDefinitionInput = z.infer<typeof updateKnowledgeSourceDefinitionSchema>;
export type KnowledgeVectorChunkInput = z.infer<typeof knowledgeVectorChunkInputSchema>;
export type UpsertKnowledgeVectorChunksInput = z.infer<typeof upsertKnowledgeVectorChunksSchema>;
export type VectorDatabaseDefinition = z.infer<typeof vectorDatabaseDefinitionSchema>;
export type CreateVectorDatabaseDefinitionInput = z.infer<typeof createVectorDatabaseDefinitionSchema>;
export type UpdateVectorDatabaseDefinitionInput = z.infer<typeof updateVectorDatabaseDefinitionSchema>;
export type VectorChunkInput = z.infer<typeof vectorChunkInputSchema>;
export type UpsertVectorChunksInput = z.infer<typeof upsertVectorChunksSchema>;
export type VectorMetadataType = z.infer<typeof vectorMetadataValueSchema>["type"];
export type VectorMetadataValue = z.infer<typeof vectorMetadataValueSchema>;
export type VectorCustomMetadata = z.infer<typeof vectorCustomMetadataSchema>;
export type VectorMetadataField = z.infer<typeof vectorMetadataFieldSchema>;
export type VectorDocument = z.infer<typeof vectorDocumentSchema>;
export type VectorFolder = z.infer<typeof vectorFolderSchema>;
export type CreateVectorFolderInput = z.infer<typeof createVectorFolderSchema>;
export type UpdateVectorFolderInput = z.infer<typeof updateVectorFolderSchema>;
export type UpdateVectorDocumentInput = z.infer<typeof updateVectorDocumentSchema>;
export type VectorDeletionImpact = z.infer<typeof vectorDeletionImpactSchema>;
export type VectorDocumentChunk = z.infer<typeof vectorDocumentChunkSchema>;
export type VectorDocumentDetail = z.infer<typeof vectorDocumentDetailSchema>;
export type VectorDocumentChunks = z.infer<typeof vectorDocumentChunksSchema>;
export type VectorIngestionJob = z.infer<typeof vectorIngestionJobSchema>;
export type VectorDatabaseStats = z.infer<typeof vectorDatabaseStatsSchema>;
export type VectorDatabaseOverview = z.infer<typeof vectorDatabaseOverviewSchema>;
export type VectorDatabaseSearchInput = z.infer<typeof vectorDatabaseSearchInputSchema>;
export type VectorDatabaseSearchResult = z.infer<typeof vectorDatabaseSearchResultSchema>;
