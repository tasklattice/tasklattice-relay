import { z } from "zod";
import {
  K8S_DNS_LABEL_MAX_LENGTH,
  createK8sResourceNameSchema,
} from "./k8s-name.js";

export const providerKinds = [
  "openai",
  "anthropic",
  "gemini",
  "deepseek",
  "qwen",
  "moonshot",
  "zai",
  "minimax",
  "baidu-qianfan",
  "volcengine",
  "nvidia-nim",
  "azure-openai",
  "aws-bedrock",
  "vertex-ai",
  "openrouter",
  "ollama",
  "vllm",
  "huggingface",
  "custom-openai-compatible",
  "custom-anthropic-compatible",
] as const;

export const providerWireEndpoints = [
  "/v1/chat/completions",
  "/v1/responses",
  "/v1/messages",
] as const;

export const providerWireEndpointSchema = z.enum(providerWireEndpoints);
export type ProviderWireEndpoint = z.infer<typeof providerWireEndpointSchema>;

export const anthropicMessagesModes = [
  "native",
  "chat_completions",
  "responses",
] as const;

export const anthropicMessagesModeSchema = z.enum(anthropicMessagesModes);
export type AnthropicMessagesMode = z.infer<typeof anthropicMessagesModeSchema>;

export const providerProtocolCapabilitiesSchema = z.object({
  nativeEndpoints: z.array(providerWireEndpointSchema).min(1),
  dropUnsupportedParams: z.boolean(),
  anthropicMessagesMode: anthropicMessagesModeSchema,
});

export type ProviderProtocolCapabilities = z.infer<
  typeof providerProtocolCapabilitiesSchema
>;

export const providerResourceStatuses = ["VALIDATED", "DEGRADED", "FAILED"] as const;
export type ProviderResourceStatus = (typeof providerResourceStatuses)[number];
export type ProviderKind = (typeof providerKinds)[number];

export const modelTypes = ["llm", "text-embedding", "speech-to-text"] as const;

export const modelCapabilities = [
  "reasoning",
  "vision",
  "ocr",
  "document-understanding",
  "tool-calling",
  "structured-output",
  "code",
  "multilingual",
] as const;
export const modelInputModalities = [
  "text",
  "image",
  "audio",
  "document",
] as const;
export const modelOutputModalities = [
  "text",
  "embedding",
] as const;

export type ModelType = (typeof modelTypes)[number];
export type ModelCapability = (typeof modelCapabilities)[number];
export type ModelInputModality = (typeof modelInputModalities)[number];
export type ModelOutputModality = (typeof modelOutputModalities)[number];

export const complianceDomains = [
  "GLOBAL",
  "CN_MAINLAND",
  "EU_EEA",
  "US",
  "UK",
  "APAC_EX_CN",
] as const;
export type ComplianceDomain = (typeof complianceDomains)[number];

export const complianceDomainCatalog = [
  {
    id: "GLOBAL",
    label: "Global",
    description: "No project-level residency restriction. Provider terms still apply.",
    endpointRegion: "global",
  },
  {
    id: "CN_MAINLAND",
    label: "Mainland China",
    description: "Keep registered endpoints and routing fallbacks in Mainland China.",
    endpointRegion: "cn-mainland",
  },
  {
    id: "EU_EEA",
    label: "EU / EEA",
    description: "Keep registered endpoints and routing fallbacks in the EU or EEA.",
    endpointRegion: "eu-eea",
  },
  {
    id: "US",
    label: "United States",
    description: "Keep registered endpoints and routing fallbacks in the United States.",
    endpointRegion: "us",
  },
  {
    id: "UK",
    label: "United Kingdom",
    description: "Keep registered endpoints and routing fallbacks in the United Kingdom.",
    endpointRegion: "uk",
  },
  {
    id: "APAC_EX_CN",
    label: "APAC (excluding Mainland China)",
    description: "Keep registered endpoints and routing fallbacks in APAC outside Mainland China.",
    endpointRegion: "apac-ex-cn",
  },
] as const satisfies ReadonlyArray<{
  id: ComplianceDomain;
  label: string;
  description: string;
  endpointRegion: string;
}>;

/**
 * Provider boundaries describe the endpoint configurations that TaskLattice Relay can
 * guide and validate. They are routing constraints, not legal certifications.
 * GLOBAL is intentionally available to every connector because it imposes no
 * project-level residency restriction.
 */
const globalComplianceOnly = ["GLOBAL"] as const;
const globalAndCnCompliance = ["GLOBAL", "CN_MAINLAND"] as const;
const cloudExCnCompliance = ["GLOBAL", "EU_EEA", "US", "UK", "APAC_EX_CN"] as const;

export const providerComplianceDomains = {
  openai: globalComplianceOnly,
  anthropic: globalComplianceOnly,
  gemini: globalComplianceOnly,
  deepseek: globalComplianceOnly,
  qwen: ["GLOBAL", "CN_MAINLAND", "APAC_EX_CN"],
  moonshot: globalAndCnCompliance,
  zai: globalComplianceOnly,
  minimax: globalComplianceOnly,
  "baidu-qianfan": globalAndCnCompliance,
  volcengine: globalAndCnCompliance,
  "nvidia-nim": globalComplianceOnly,
  "azure-openai": globalComplianceOnly,
  "aws-bedrock": cloudExCnCompliance,
  "vertex-ai": cloudExCnCompliance,
  openrouter: globalComplianceOnly,
  ollama: complianceDomains,
  vllm: complianceDomains,
  huggingface: globalComplianceOnly,
  "custom-openai-compatible": complianceDomains,
  "custom-anthropic-compatible": complianceDomains,
} as const satisfies Record<ProviderKind, ReadonlyArray<ComplianceDomain>>;

export function providerSupportsComplianceDomain(
  provider: ProviderKind,
  domain: ComplianceDomain,
): boolean {
  return (providerComplianceDomains[provider] as ReadonlyArray<ComplianceDomain>).includes(domain);
}

export const modelRoutingStatuses = [
  "DRAFT",
  "VALIDATING",
  "READY",
  "DEGRADED",
  "NON_COMPLIANT",
  "SUSPENDED",
  "UNSUPPORTED",
] as const;
export const modelRoutingCapabilityStates = ["ENABLED", "DISABLED", "UNKNOWN"] as const;
export const modelRoutingModes = ["SINGLE", "COMPLEXITY", "SEMANTIC"] as const;

export type ModelRoutingStatus = (typeof modelRoutingStatuses)[number];
export type ModelRoutingCapabilityState = (typeof modelRoutingCapabilityStates)[number];
export type ModelRoutingMode = (typeof modelRoutingModes)[number];

export interface ProviderPresetModel {
  modelId: string;
  displayName: string;
  modelType: ModelType;
  capabilities?: Array<ModelCapability> | undefined;
  inputModalities?: Array<ModelInputModality> | undefined;
  outputModalities?: Array<ModelOutputModality> | undefined;
  inputFeePerMillionTokens?: number | undefined;
  outputFeePerMillionTokens?: number | undefined;
  feePerAudioMinute?: number | undefined;
}

export const providerPresets = [
  {
    id: "openai",
    name: "OpenAI",
    category: "Popular",
    description: "OpenAI language, embedding, and transcription models.",
    endpoint: "https://api.openai.com/v1",
    icon: "/assets/providers/openai.webp",
    modelTypes: ["llm", "text-embedding", "speech-to-text"],
    defaultModels: [
      { modelId: "gpt-5.2", displayName: "GPT-5.2", modelType: "llm" },
      { modelId: "text-embedding-3-large", displayName: "Text Embedding 3 Large", modelType: "text-embedding" },
      { modelId: "gpt-4o-transcribe", displayName: "GPT-4o Transcribe", modelType: "speech-to-text" },
    ],
  },
  {
    id: "anthropic",
    name: "Anthropic",
    category: "Popular",
    description: "Claude models through Anthropic's native API.",
    endpoint: "https://api.anthropic.com",
    icon: "/assets/providers/anthropic.webp",
    modelTypes: ["llm"],
    defaultModels: [
      { modelId: "claude-sonnet-4-5-20250929", displayName: "Claude Sonnet 4.5", modelType: "llm" },
    ],
  },
  {
    id: "gemini",
    name: "Google Gemini",
    category: "Popular",
    description: "Gemini models through Google AI Studio.",
    endpoint: "https://generativelanguage.googleapis.com",
    icon: "/assets/providers/gemini.webp",
    modelTypes: ["llm", "text-embedding"],
    defaultModels: [
      { modelId: "gemini-2.5-pro", displayName: "Gemini 2.5 Pro", modelType: "llm" },
      { modelId: "gemini-embedding-001", displayName: "Gemini Embedding 001", modelType: "text-embedding" },
    ],
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    category: "Popular",
    description: "DeepSeek's OpenAI-compatible language model API.",
    endpoint: "https://api.deepseek.com/v1",
    icon: "/assets/providers/deepseek.webp",
    modelTypes: ["llm"],
    defaultModels: [
      {
        modelId: "deepseek-v4-flash",
        displayName: "DeepSeek V4 Flash",
        modelType: "llm",
        inputFeePerMillionTokens: 0.14,
        outputFeePerMillionTokens: 0.28,
      },
      {
        modelId: "deepseek-v4-pro",
        displayName: "DeepSeek V4 Pro",
        modelType: "llm",
        inputFeePerMillionTokens: 0.435,
        outputFeePerMillionTokens: 0.87,
      },
    ],
  },
  {
    id: "qwen",
    name: "Qwen / DashScope",
    category: "Chinese Providers",
    description: "Qwen models through DashScope's regional endpoints.",
    endpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    icon: "/assets/providers/qwen.webp",
    modelTypes: ["llm", "text-embedding"],
    defaultModels: [
      { modelId: "qwen-plus", displayName: "Qwen Plus", modelType: "llm" },
      { modelId: "text-embedding-v4", displayName: "Text Embedding V4", modelType: "text-embedding" },
    ],
  },
  {
    id: "moonshot",
    name: "Moonshot / Kimi",
    category: "Chinese Providers",
    description: "Kimi models through Moonshot's China or global endpoint.",
    endpoint: "https://api.moonshot.cn/v1",
    icon: "/assets/providers/kimi.webp",
    modelTypes: ["llm"],
    defaultModels: [
      { modelId: "kimi-k2.5", displayName: "Kimi K2.5", modelType: "llm" },
      { modelId: "moonshot-v1-128k", displayName: "Moonshot V1 128K", modelType: "llm" },
    ],
  },
  {
    id: "zai",
    name: "Zhipu / Z.AI",
    category: "Chinese Providers",
    description: "GLM models through the Z.AI API.",
    endpoint: "https://api.z.ai/api/paas/v4",
    icon: "/assets/providers/zai.webp",
    modelTypes: ["llm"],
    defaultModels: [
      { modelId: "glm-4.5", displayName: "GLM 4.5", modelType: "llm" },
    ],
  },
  {
    id: "minimax",
    name: "MiniMax",
    category: "Chinese Providers",
    description: "MiniMax language models through its native endpoint.",
    endpoint: "https://api.minimax.io/v1",
    icon: "/assets/providers/minimax.webp",
    modelTypes: ["llm"],
    defaultModels: [
      { modelId: "MiniMax-M2.1", displayName: "MiniMax M2.1", modelType: "llm" },
    ],
  },
  {
    id: "baidu-qianfan",
    name: "Baidu Qianfan",
    category: "Chinese Providers",
    description: "ERNIE and partner models through Qianfan's OpenAI-compatible API.",
    endpoint: "https://qianfan.baidubce.com/v2",
    icon: "/assets/providers/baidu.webp",
    modelTypes: ["llm", "text-embedding"],
    defaultModels: [
      { modelId: "ernie-4.5-turbo-128k", displayName: "ERNIE 4.5 Turbo", modelType: "llm" },
    ],
  },
  {
    id: "volcengine",
    name: "ByteDance / Doubao",
    category: "Chinese Providers",
    description: "Doubao deployments hosted by Volcengine Ark.",
    endpoint: "https://ark.cn-beijing.volces.com/api/v3",
    icon: "/assets/providers/volcengine.webp",
    modelTypes: ["llm", "text-embedding"],
    defaultModels: [],
  },
  {
    id: "nvidia-nim",
    name: "NVIDIA NIM",
    category: "Infrastructure",
    description: "NVIDIA-hosted or self-hosted NIM inference endpoints.",
    endpoint: "https://integrate.api.nvidia.com/v1",
    icon: "/assets/providers/nvidia.webp",
    modelTypes: ["llm", "text-embedding"],
    defaultModels: [
      { modelId: "meta/llama-3.3-70b-instruct", displayName: "Llama 3.3 70B Instruct", modelType: "llm" },
      {
        modelId: "nvidia/llama-nemotron-embed-vl-1b-v2",
        displayName: "Llama Nemotron Embed VL 1B v2",
        modelType: "text-embedding",
      },
    ],
  },
  {
    id: "azure-openai",
    name: "Azure OpenAI",
    category: "Infrastructure",
    description: "Azure OpenAI deployments with explicit API versioning.",
    endpoint: null,
    icon: "/assets/providers/azure.webp",
    modelTypes: ["llm", "text-embedding", "speech-to-text"],
    defaultModels: [],
  },
  {
    id: "aws-bedrock",
    name: "AWS Bedrock",
    category: "Infrastructure",
    description: "Foundation models through AWS Bedrock Runtime.",
    endpoint: null,
    icon: "/assets/providers/aws.webp",
    modelTypes: ["llm", "text-embedding"],
    defaultModels: [
      { modelId: "anthropic.claude-3-5-sonnet-20241022-v2:0", displayName: "Claude 3.5 Sonnet", modelType: "llm" },
    ],
  },
  {
    id: "vertex-ai",
    name: "Google Vertex AI",
    category: "Infrastructure",
    description: "Google Cloud-hosted foundation models through Vertex AI.",
    endpoint: null,
    icon: "/assets/providers/vertex.webp",
    modelTypes: ["llm", "text-embedding"],
    defaultModels: [
      { modelId: "gemini-2.5-pro", displayName: "Gemini 2.5 Pro", modelType: "llm" },
    ],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    category: "Infrastructure",
    description: "A unified endpoint for models from multiple providers.",
    endpoint: "https://openrouter.ai/api/v1",
    icon: "/assets/providers/openrouter.webp",
    modelTypes: ["llm"],
    defaultModels: [
      { modelId: "openai/gpt-5", displayName: "GPT-5 via OpenRouter", modelType: "llm" },
    ],
  },
  {
    id: "ollama",
    name: "Ollama",
    category: "Self-Hosted / Custom",
    description: "Models served by an Ollama runtime on your network.",
    endpoint: "http://host.docker.internal:11434",
    icon: "/assets/providers/ollama.webp",
    modelTypes: ["llm", "text-embedding"],
    defaultModels: [
      { modelId: "llama3.2", displayName: "Llama 3.2", modelType: "llm" },
    ],
  },
  {
    id: "vllm",
    name: "vLLM",
    category: "Self-Hosted / Custom",
    description: "An OpenAI-compatible vLLM inference server.",
    endpoint: null,
    icon: "/assets/providers/vllm.webp",
    modelTypes: ["llm", "text-embedding"],
    defaultModels: [],
  },
  {
    id: "huggingface",
    name: "Hugging Face",
    category: "Infrastructure",
    description: "Serverless providers or a dedicated Hugging Face endpoint.",
    endpoint: null,
    icon: "/assets/providers/huggingface.webp",
    modelTypes: ["llm", "text-embedding"],
    defaultModels: [
      { modelId: "meta-llama/Llama-3.3-70B-Instruct", displayName: "Llama 3.3 70B Instruct", modelType: "llm" },
    ],
  },
  {
    id: "custom-openai-compatible",
    name: "OpenAI-compatible (Custom)",
    category: "Self-Hosted / Custom",
    description: "Any OpenAI-compatible endpoint managed by your organization.",
    endpoint: null,
    icon: "/assets/providers/custom.svg",
    modelTypes: ["llm", "text-embedding", "speech-to-text"],
    defaultModels: [],
  },
  {
    id: "custom-anthropic-compatible",
    name: "Anthropic-compatible (Custom)",
    category: "Self-Hosted / Custom",
    description: "A custom endpoint implementing the Anthropic Messages API.",
    endpoint: null,
    icon: "/assets/providers/custom-anthropic.svg",
    modelTypes: ["llm"],
    defaultModels: [],
  },
] as const satisfies ReadonlyArray<{
  id: ProviderKind;
  name: string;
  category: "Popular" | "Chinese Providers" | "Infrastructure" | "Self-Hosted / Custom";
  description: string;
  endpoint: string | null;
  icon: string;
  modelTypes: ReadonlyArray<ModelType>;
  defaultModels: readonly ProviderPresetModel[];
}>;

const connectionNameSchema = z.string().trim().min(3, "Provider name must contain at least 3 characters.").max(48);
const apiKeySchema = z.string().trim().min(1, "API key is required.").max(8_192);
const optionalApiKeyCredentialsSchema = z.object({ apiKey: z.string().trim().max(8_192).optional() });
const requiredApiKeyCredentialsSchema = z.object({ apiKey: apiKeySchema });
const endpointSchema = z.string().trim().url("Enter a valid API endpoint URL.");
const optionalText = z.string().trim().max(512).optional();
const skipTlsVerifySchema = z.boolean().optional();

const providerDraft = <
  T extends ProviderKind,
  C extends z.ZodTypeAny,
  K extends z.ZodTypeAny,
>(
  provider: T,
  config: C,
  credentials: K,
) => z.object({
  provider: z.literal(provider),
  name: connectionNameSchema,
  skipTlsVerify: skipTlsVerifySchema,
  config,
  credentials,
});

const keyedDraft = <T extends ProviderKind>(provider: T, endpoint: string) =>
  providerDraft(
    provider,
    z.object({ endpoint: endpointSchema.default(endpoint) }),
    requiredApiKeyCredentialsSchema,
  );

export const providerConnectionDraftSchema = z.discriminatedUnion("provider", [
  providerDraft("openai", z.object({ endpoint: endpointSchema.default("https://api.openai.com/v1"), organization: optionalText }), requiredApiKeyCredentialsSchema),
  keyedDraft("anthropic", "https://api.anthropic.com"),
  keyedDraft("gemini", "https://generativelanguage.googleapis.com"),
  keyedDraft("deepseek", "https://api.deepseek.com/v1"),
  providerDraft("qwen", z.object({ region: z.enum(["cn", "international"]), endpoint: endpointSchema }), requiredApiKeyCredentialsSchema),
  providerDraft("moonshot", z.object({ region: z.enum(["cn", "global"]), endpoint: endpointSchema }), requiredApiKeyCredentialsSchema),
  keyedDraft("zai", "https://api.z.ai/api/paas/v4"),
  keyedDraft("minimax", "https://api.minimax.io/v1"),
  providerDraft("baidu-qianfan", z.object({ endpoint: endpointSchema.default("https://qianfan.baidubce.com/v2"), appId: optionalText }), requiredApiKeyCredentialsSchema),
  providerDraft("volcengine", z.object({ endpoint: endpointSchema.default("https://ark.cn-beijing.volces.com/api/v3"), endpointId: z.string().trim().min(1, "Endpoint ID is required.").max(256) }), requiredApiKeyCredentialsSchema),
  keyedDraft("nvidia-nim", "https://integrate.api.nvidia.com/v1"),
  providerDraft("azure-openai", z.object({ endpoint: endpointSchema, apiVersion: z.string().trim().min(1, "API version is required.").max(64), deployment: z.string().trim().min(1, "Deployment name is required.").max(256) }), requiredApiKeyCredentialsSchema),
  providerDraft("aws-bedrock", z.object({ region: z.string().trim().min(2, "AWS region is required.").max(64), roleArn: optionalText }), z.object({ accessKeyId: apiKeySchema, secretAccessKey: apiKeySchema, sessionToken: z.string().trim().max(8_192).optional() })),
  providerDraft("vertex-ai", z.object({ project: z.string().trim().min(1, "Google Cloud project is required.").max(256), location: z.string().trim().min(1, "Google Cloud location is required.").max(128) }), z.object({ serviceAccountJson: z.string().trim().min(2, "Service-account JSON is required.").max(64_000) })),
  providerDraft("openrouter", z.object({ endpoint: endpointSchema.default("https://openrouter.ai/api/v1"), siteUrl: z.string().trim().url().optional(), appName: optionalText }), requiredApiKeyCredentialsSchema),
  providerDraft("ollama", z.object({ endpoint: endpointSchema }), z.object({})),
  providerDraft("vllm", z.object({ endpoint: endpointSchema }), optionalApiKeyCredentialsSchema),
  providerDraft("huggingface", z.object({ mode: z.enum(["serverless", "dedicated"]), endpoint: endpointSchema.optional(), inferenceProvider: optionalText }), requiredApiKeyCredentialsSchema),
  providerDraft("custom-openai-compatible", z.object({ endpoint: endpointSchema }), optionalApiKeyCredentialsSchema),
  providerDraft("custom-anthropic-compatible", z.object({ endpoint: endpointSchema }), requiredApiKeyCredentialsSchema),
]);

export const providerModelSelectionSchema = z.object({
  modelId: z.string().trim().min(1).max(256),
  displayName: z.string().trim().min(1).max(160),
  modelType: z.enum(modelTypes),
  capabilities: z.array(z.enum(modelCapabilities)).max(modelCapabilities.length).optional(),
  inputModalities: z.array(z.enum(modelInputModalities)).min(1).max(modelInputModalities.length).optional(),
  outputModalities: z.array(z.enum(modelOutputModalities)).min(1).max(modelOutputModalities.length).optional(),
  inputFeePerMillionTokens: z.number().min(0).max(1_000_000).optional(),
  outputFeePerMillionTokens: z.number().min(0).max(1_000_000).optional(),
  feePerAudioMinute: z.number().min(0).max(1_000_000).optional(),
});

export const discoverProviderModelsSchema = providerConnectionDraftSchema;
export const createProviderConnectionSchema = z.object({
  connection: providerConnectionDraftSchema,
  models: z.array(providerModelSelectionSchema).min(1).max(100),
  complianceDomain: z.enum(complianceDomains),
});

export const createModelDeploymentSchema = providerModelSelectionSchema.extend({
  providerAccountId: z.string().trim().min(1),
  modelId: z.string().trim().min(1).max(160),
});

export type ProviderConnectionDraft = z.infer<typeof providerConnectionDraftSchema>;
export type DiscoverProviderModelsInput = z.infer<typeof discoverProviderModelsSchema>;
export type ProviderModelSelection = z.infer<typeof providerModelSelectionSchema>;
export type CreateProviderConnectionInput = z.infer<typeof createProviderConnectionSchema>;
export type CreateModelDeploymentInput = z.infer<typeof createModelDeploymentSchema>;

export const createInferenceGatewaySchema = z.object({
  name: createK8sResourceNameSchema(3, K8S_DNS_LABEL_MAX_LENGTH),
  baseUrl: z.string().trim().url(),
  adminUiUrl: z.string().trim().url(),
  adminCredentialRef: z.string().trim().min(1).max(160),
});
export type CreateInferenceGatewayInput = z.infer<typeof createInferenceGatewaySchema>;

const modelDeploymentIdSchema = z.string().uuid();
const fallbackModelDeploymentIdsSchema = z.array(modelDeploymentIdSchema).max(8).default([]);
const retryCountSchema = z.number().int().min(0).max(10).default(2);
const semanticRouteSchema = z.object({
  intent: z.string().trim().min(2).max(64).regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use lowercase letters, numbers, and hyphens.",
  ),
  description: z.string().trim().min(3).max(240),
  modelDeploymentId: modelDeploymentIdSchema,
  utterances: z.array(z.string().trim().min(2).max(500)).min(2).max(50),
  scoreThreshold: z.number().min(0).max(1).default(0.5),
}).strict();

const routingPolicyCommonFields = {
  version: z.literal(1).default(1),
  fallbackModelDeploymentIds: fallbackModelDeploymentIdsSchema,
  retries: retryCountSchema,
};

export const modelRoutingPolicySchema = z.discriminatedUnion("mode", [
  z.object({
    ...routingPolicyCommonFields,
    mode: z.literal("SINGLE"),
    modelDeploymentId: modelDeploymentIdSchema,
  }).strict(),
  z.object({
    ...routingPolicyCommonFields,
    mode: z.literal("COMPLEXITY"),
    simpleModelDeploymentId: modelDeploymentIdSchema,
    complexModelDeploymentId: modelDeploymentIdSchema,
  }).strict(),
  z.object({
    ...routingPolicyCommonFields,
    mode: z.literal("SEMANTIC"),
    defaultModelDeploymentId: modelDeploymentIdSchema,
    embeddingModelDeploymentId: modelDeploymentIdSchema,
    routes: z.array(semanticRouteSchema).min(1).max(16),
  }).strict(),
]).superRefine((policy, context) => {
  if (
    policy.mode === "SINGLE"
    && policy.fallbackModelDeploymentIds.includes(policy.modelDeploymentId)
  ) {
    context.addIssue({
      code: "custom",
      path: ["fallbackModelDeploymentIds"],
      message: "Fallbacks must be different from the primary model.",
    });
  }
  if (policy.mode === "COMPLEXITY") {
    if (policy.simpleModelDeploymentId === policy.complexModelDeploymentId) {
      context.addIssue({
        code: "custom",
        path: ["complexModelDeploymentId"],
        message: "Simple and complex tiers must use different model deployments.",
      });
    }
    if (
      policy.fallbackModelDeploymentIds.includes(policy.simpleModelDeploymentId)
      || policy.fallbackModelDeploymentIds.includes(policy.complexModelDeploymentId)
    ) {
      context.addIssue({
        code: "custom",
        path: ["fallbackModelDeploymentIds"],
        message: "Fallbacks must be different from both routing tiers.",
      });
    }
  }
  if (policy.mode === "SEMANTIC") {
    const routeIntents = policy.routes.map((route) => route.intent);
    if (new Set(routeIntents).size !== routeIntents.length) {
      context.addIssue({
        code: "custom",
        path: ["routes"],
        message: "Semantic route intents must be unique.",
      });
    }
    const routeTargets = policy.routes.map((route) => route.modelDeploymentId);
    if (new Set(routeTargets).size !== routeTargets.length) {
      context.addIssue({
        code: "custom",
        path: ["routes"],
        message: "Each semantic route must target a different model deployment.",
      });
    }
    if (routeTargets.includes(policy.defaultModelDeploymentId)) {
      context.addIssue({
        code: "custom",
        path: ["routes"],
        message: "Semantic route targets must be different from the default model.",
      });
    }
    const routedModels = new Set([
      policy.defaultModelDeploymentId,
      ...routeTargets,
    ]);
    if (policy.fallbackModelDeploymentIds.some((id) => routedModels.has(id))) {
      context.addIssue({
        code: "custom",
        path: ["fallbackModelDeploymentIds"],
        message: "Fallbacks must be different from the default and routed models.",
      });
    }
  }
});

const modelRoutingKeyPolicyValueSchema = z.object({
  perInstance: z.literal(true).default(true),
  rotationDays: z.number().int().min(1).max(365).default(90),
});
const modelRoutingKeyPolicySchema = modelRoutingKeyPolicyValueSchema.default({
  perInstance: true,
  rotationDays: 90,
});

const modelRoutingAuditPolicyValueSchema = z.object({
  controlPlane: z.literal(true).default(true),
  requestLogs: z.boolean().default(true),
  capturePrompts: z.literal(false).default(false),
});
const modelRoutingAuditPolicySchema = modelRoutingAuditPolicyValueSchema.default({
  controlPlane: true,
  requestLogs: true,
  capturePrompts: false,
});

const modelRoutingMutableFields = {
  name: createK8sResourceNameSchema(2, K8S_DNS_LABEL_MAX_LENGTH),
  description: z.string().trim().max(300),
  isDefault: z.boolean(),
  keyPolicy: modelRoutingKeyPolicyValueSchema,
  auditPolicy: modelRoutingAuditPolicyValueSchema,
  routingPolicy: modelRoutingPolicySchema,
};

export const createModelRoutingSchema = z.object({
  ...modelRoutingMutableFields,
  description: modelRoutingMutableFields.description.default(""),
  gatewayId: z.string().trim().min(1),
  complianceDomain: z.enum(complianceDomains),
  isDefault: modelRoutingMutableFields.isDefault.default(false),
  keyPolicy: modelRoutingKeyPolicySchema,
  auditPolicy: modelRoutingAuditPolicySchema,
}).strict();

export const updateModelRoutingSchema = z.object({
  ...modelRoutingMutableFields,
  suspended: z.boolean(),
}).partial().strict();

export type ModelRoutingPolicy = z.infer<typeof modelRoutingPolicySchema>;
export type CreateModelRoutingInput = z.infer<typeof createModelRoutingSchema>;
export type UpdateModelRoutingInput = z.infer<typeof updateModelRoutingSchema>;

export interface InferenceGateway {
  id: string;
  name: string;
  baseUrl: string;
  adminUiUrl: string;
  credentialSource: "ENVIRONMENT" | "SECRET_REFERENCE";
  status: "UNKNOWN" | "READY" | "DEGRADED";
  validationMessage: string;
  validatedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ModelRoutingCondition {
  type: "BINDING" | "GATEWAY" | "COMPLIANCE" | "CAPABILITY";
  status: "PASS" | "FAIL" | "UNKNOWN";
  reason: string;
}

export interface ModelRoutingCapabilities {
  automaticRouting: ModelRoutingCapabilityState;
  routerType: "COMPLEXITY_ROUTER" | "SEMANTIC_ROUTER" | "OTHER" | "UNKNOWN";
  complexityTierCount?: number;
  semanticRouteCount?: number;
  sessionAffinity: ModelRoutingCapabilityState;
  adaptiveRouting: ModelRoutingCapabilityState;
  failover: ModelRoutingCapabilityState;
  generalFallback: ModelRoutingCapabilityState;
  contextWindowFallback: ModelRoutingCapabilityState;
  contentPolicyFallback: ModelRoutingCapabilityState;
  retries: ModelRoutingCapabilityState;
  requestAudit: ModelRoutingCapabilityState;
}

export interface InferenceResourceOrigin {
  scope: "PROJECT" | "DEPARTMENT";
  scopeId: string;
  scopeName?: string;
  inherited: boolean;
  editable: boolean;
  accessSources?: Array<
    | "PROJECT_INHERITANCE"
    | "DEPARTMENT_ASSIGNMENT"
    | "ROUTING_DEPENDENCY"
  >;
  routingDependencyIds?: string[];
  projectDefault?: {
    slot: "CHAT" | "EMBEDDING" | "SPEECH_TO_TEXT" | "ROUTING";
    managedBy: "PROJECT" | "DEPARTMENT";
  };
}

export interface ModelRouting {
  id: string;
  name: string;
  description: string;
  gatewayId: string;
  managementMode: "LITELLM_MANAGED";
  publicModelAlias: string;
  routingPolicy: ModelRoutingPolicy;
  complianceDomain: ComplianceDomain;
  status: ModelRoutingStatus;
  isDefault: boolean;
  keyPolicy: CreateModelRoutingInput["keyPolicy"];
  auditPolicy: CreateModelRoutingInput["auditPolicy"];
  capabilities: ModelRoutingCapabilities;
  conditions: ModelRoutingCondition[];
  configurationHash: string;
  observedGeneration: number;
  validationMessage: string;
  liteLLMTeamId?: string;
  liteLLMVersion?: string;
  consumers: number;
  lastSynchronizedAt?: string;
  createdAt: string;
  updatedAt: string;
  origin?: InferenceResourceOrigin;
}

export interface ModelRoutingBinding {
  id: string;
  modelRoutingId: string;
  agentId: string;
  liteLLMTeamId: string;
  liteLLMTokenId: string;
  keyAlias: string;
  keyFingerprint: string;
  status: "ACTIVE" | "REVOKED";
  createdAt: string;
  revokedAt?: string;
}

export type ModelRoutingConsumer = Omit<ModelRoutingBinding, "liteLLMTokenId">;

export interface ModelRoutingAuditEvent {
  eventId: string;
  timestamp: string;
  actor: string;
  type: string;
  modelRoutingId: string;
  agentId?: string;
  configurationHash: string;
  complianceDomain: ComplianceDomain;
  result: "SUCCESS" | "FAILED";
  reason: string;
}

export interface ProviderValidationCheck {
  id: "endpoint" | "catalog" | "credentials" | "inference";
  label: string;
  status: "PASS" | "FAIL" | "SKIP";
}

export interface ProviderAccount {
  id: string;
  name: string;
  providerKind: ProviderKind;
  presetId: ProviderKind;
  endpoint: string;
  skipTlsVerify?: boolean;
  config: Record<string, unknown>;
  complianceDomain: ComplianceDomain;
  endpointRegion: string;
  crossBorderTransfer: false;
  discoveredModels: string[];
  status: ProviderResourceStatus;
  checks: ProviderValidationCheck[];
  credentialState: "STORED";
  validationMessage: string;
  validationLatencyMs?: number;
  validatedAt?: string;
  createdAt: string;
  updatedAt: string;
  origin?: InferenceResourceOrigin;
}

export interface ProviderDiscoveryResult {
  providerKind: ProviderKind;
  mode: "remote" | "suggested" | "manual";
  models: ProviderPresetModel[];
  checks: ProviderValidationCheck[];
  message: string;
  latencyMs?: number;
}

export interface ProviderModelFailure {
  model: ProviderModelSelection;
  message: string;
}

export interface ProviderConnectionCreationResult {
  account: ProviderAccount;
  models: ModelDeployment[];
  failures: ProviderModelFailure[];
}

export interface ModelDeployment extends CreateModelDeploymentInput {
  capabilities: ModelCapability[];
  inputModalities: ModelInputModality[];
  outputModalities: ModelOutputModality[];
  id: string;
  providerPresetId: ProviderKind;
  providerName: string;
  endpoint: string;
  complianceDomain: ComplianceDomain;
  endpointRegion: string;
  crossBorderTransfer: false;
  litellmModelName: string;
  litellmModelId?: string;
  status: ProviderResourceStatus;
  checks: ProviderValidationCheck[];
  validationMessage: string;
  validationLatencyMs?: number;
  validatedAt?: string;
  createdAt: string;
  updatedAt: string;
  origin?: InferenceResourceOrigin;
}

export type ModelRemovalDependencyKind =
  | "DURABLE_MEMORY"
  | "INSTANCE"
  | "MODEL_ROUTING"
  | "PROJECT"
  | "VECTOR_DATABASE";

export interface ModelRemovalDependency {
  direct: boolean;
  id: string;
  kind: ModelRemovalDependencyKind;
  name: string;
}

export interface ModelRemovalImpact {
  blocking: boolean;
  dependencies: ModelRemovalDependency[];
  modelId: string;
  modelName: string;
  remainingValidatedEmbeddingModels: number;
}

export interface DepartmentInferenceAvailability {
  departmentId: string;
  departmentName: string;
  models: ModelDeployment[];
  routings: ModelRouting[];
}

export const assignDepartmentInferenceResourceSchema = z.object({
  projectIds: z.array(z.string().trim().min(1).max(160))
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, "Project IDs must be unique."),
  setAsProjectDefault: z.boolean().default(false),
}).strict();

export type AssignDepartmentInferenceResourceInput = z.infer<
  typeof assignDepartmentInferenceResourceSchema
>;

export interface DepartmentInferenceResourceProjectAssignment {
  projectId: string;
  projectName: string;
  projectInherited: boolean;
  departmentAssigned: boolean;
  isProjectDefault: boolean;
  defaultManagedBy?: "PROJECT" | "DEPARTMENT";
}

export interface DepartmentInferenceResourceAssignmentView {
  departmentId: string;
  resourceId: string;
  resourceKind: "MODEL" | "ROUTING";
  dependencies: Array<{
    id: string;
    name: string;
    modelType: ModelType;
  }>;
  projects: DepartmentInferenceResourceProjectAssignment[];
}
