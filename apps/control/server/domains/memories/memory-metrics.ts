import { timingSafeEqual } from "node:crypto";
import { Counter, Gauge, Histogram, Registry } from "@prometheus-io/client";
import { getControlConfig } from "../../infra/config/control-config";
import type { PrismaClient } from "../../infra/generated/prisma/client";

const MEMORY_STATUSES = [
  "provisioning",
  "ready",
  "degraded",
  "unbound",
  "deleting",
  "deletion_failed",
  "deleted",
] as const;
const OUTBOX_STATUSES = [
  "pending",
  "processing",
  "retry",
  "delivered",
  "dead_letter",
] as const;
const RECALL_OUTCOMES = ["success", "timeout", "failure"] as const;
const RETAIN_OUTCOMES = ["success", "failure"] as const;
const LIFECYCLE_OPERATIONS = ["provisioning", "deletion"] as const;
const PROVIDER_HEALTH = ["healthy", "degraded", "unavailable"] as const;
const DURATION_BUCKETS = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30];

type RecallOutcome = (typeof RECALL_OUTCOMES)[number];
type RetainOutcome = (typeof RETAIN_OUTCOMES)[number];
type LifecycleOperation = (typeof LIFECYCLE_OPERATIONS)[number];
export type MemoryProviderHealth = (typeof PROVIDER_HEALTH)[number];

export class MemoryMetrics {
  readonly registry = new Registry();
  private readonly recallTotal: Counter<"outcome">;
  private readonly recallDuration: Histogram<"outcome">;
  private readonly retainTotal: Counter<"outcome">;
  private readonly retainDuration: Histogram<"outcome">;
  private readonly lifecycleFailures: Counter<"operation">;
  private readonly outboxRetries: Counter;
  private readonly outboxDeadLetters: Counter;
  private readonly providerHealth: Gauge<"status">;

  constructor() {
    this.recallTotal = new Counter({
      name: "tali_memory_recall_total",
      help: "Relay Memory recall attempts by outcome.",
      labelNames: ["outcome"] as const,
      registers: [this.registry],
    });
    this.recallDuration = new Histogram({
      name: "tali_memory_recall_duration_seconds",
      help: "Relay Memory recall latency in seconds.",
      labelNames: ["outcome"] as const,
      buckets: DURATION_BUCKETS,
      registers: [this.registry],
    });
    this.retainTotal = new Counter({
      name: "tali_memory_retain_total",
      help: "Relay Memory retain deliveries by outcome.",
      labelNames: ["outcome"] as const,
      registers: [this.registry],
    });
    this.retainDuration = new Histogram({
      name: "tali_memory_retain_duration_seconds",
      help: "Relay Memory retain delivery latency in seconds.",
      labelNames: ["outcome"] as const,
      buckets: DURATION_BUCKETS,
      registers: [this.registry],
    });
    this.lifecycleFailures = new Counter({
      name: "tali_memory_lifecycle_failures_total",
      help: "Memory provisioning and deletion failures.",
      labelNames: ["operation"] as const,
      registers: [this.registry],
    });
    this.outboxRetries = new Counter({
      name: "tali_memory_outbox_retries_total",
      help: "Memory retain events scheduled for retry.",
      registers: [this.registry],
    });
    this.outboxDeadLetters = new Counter({
      name: "tali_memory_outbox_dead_letters_total",
      help: "Memory retain events sent to dead letter.",
      registers: [this.registry],
    });
    this.providerHealth = new Gauge({
      name: "tali_memory_provider_health",
      help: "Last observed Memory provider health, one-hot encoded.",
      labelNames: ["status"] as const,
      registers: [this.registry],
    });

    // Pre-initialize low-cardinality series so dashboards always see zero baselines.
    for (const outcome of RECALL_OUTCOMES) {
      this.recallTotal.inc({ outcome }, 0);
      this.recallDuration.zero({ outcome });
    }
    for (const outcome of RETAIN_OUTCOMES) {
      this.retainTotal.inc({ outcome }, 0);
      this.retainDuration.zero({ outcome });
    }
    for (const operation of LIFECYCLE_OPERATIONS) {
      this.lifecycleFailures.inc({ operation }, 0);
    }
    this.recordProviderHealth("unavailable");
  }

  observeRecall(outcome: RecallOutcome, durationSeconds: number): void {
    this.recallTotal.inc({ outcome });
    this.recallDuration.observe({ outcome }, Math.max(0, durationSeconds));
  }

  observeRetain(
    outcome: RetainOutcome,
    durationSeconds: number,
    delivery: "delivered" | "retry" | "dead_letter",
  ): void {
    this.retainTotal.inc({ outcome });
    this.retainDuration.observe({ outcome }, Math.max(0, durationSeconds));
    if (delivery === "retry") this.outboxRetries.inc();
    if (delivery === "dead_letter") this.outboxDeadLetters.inc();
  }

  recordLifecycleFailure(operation: LifecycleOperation): void {
    this.lifecycleFailures.inc({ operation });
  }

  recordProviderHealth(status: MemoryProviderHealth): void {
    for (const candidate of PROVIDER_HEALTH) {
      this.providerHealth.set({ status: candidate }, candidate === status ? 1 : 0);
    }
  }
}

export const memoryMetrics = new MemoryMetrics();

export function metricsBearerAuthorized(
  authorization: string | undefined,
  expectedToken = getControlConfig().metrics.token,
): boolean {
  if (!expectedToken) return false;
  const supplied = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!supplied) return false;
  const left = Buffer.from(supplied);
  const right = Buffer.from(expectedToken);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function metricsRequestAuthorized(
  request: Request,
  expectedToken = getControlConfig().metrics.token,
): boolean {
  return metricsBearerAuthorized(
    request.headers.get("authorization") ?? undefined,
    expectedToken,
  );
}

export async function renderMemoryMetrics(
  database: PrismaClient,
  metrics: MemoryMetrics = memoryMetrics,
  now = new Date(),
): Promise<string> {
  const [memoryGroups, activeBindings, unboundMemories, outboxGroups, oldest] =
    await Promise.all([
      database.memoryRecord.groupBy({
        by: ["status"],
        where: { deletedAt: null },
        _count: { _all: true },
      }),
      database.memoryBinding.count({ where: { status: "active" } }),
      database.memoryRecord.count({ where: { status: "unbound", deletedAt: null } }),
      database.memoryOutboxRecord.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      database.memoryOutboxRecord.findFirst({
        where: { status: { in: ["pending", "processing", "retry"] } },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      }),
    ]);
  const memoryCounts = new Map(memoryGroups.map((row) => [row.status, row._count._all]));
  const outboxCounts = new Map(outboxGroups.map((row) => [row.status, row._count._all]));
  const backlog = ["pending", "processing", "retry"].reduce(
    (sum, status) => sum + (outboxCounts.get(status as (typeof OUTBOX_STATUSES)[number]) ?? 0),
    0,
  );
  const oldestAgeSeconds = oldest
    ? Math.max(0, (now.getTime() - oldest.createdAt.getTime()) / 1_000)
    : 0;

  const snapshotRegistry = new Registry();
  const resourcesGauge = new Gauge({
    name: "tali_memory_resources",
    help: "Active Memory resources by lifecycle status.",
    labelNames: ["status"] as const,
    registers: [snapshotRegistry],
  });
  for (const status of MEMORY_STATUSES) {
    resourcesGauge.set({ status }, memoryCounts.get(status) ?? 0);
  }

  const bindingsGauge = new Gauge({
    name: "tali_memory_bindings",
    help: "Active bindings and unbound reusable Memories.",
    labelNames: ["state"] as const,
    registers: [snapshotRegistry],
  });
  bindingsGauge.set({ state: "active" }, activeBindings);
  bindingsGauge.set({ state: "unbound" }, unboundMemories);

  const outboxEventsGauge = new Gauge({
    name: "tali_memory_outbox_events",
    help: "Memory retain outbox rows by status.",
    labelNames: ["status"] as const,
    registers: [snapshotRegistry],
  });
  for (const status of OUTBOX_STATUSES) {
    outboxEventsGauge.set({ status }, outboxCounts.get(status) ?? 0);
  }

  new Gauge({
    name: "tali_memory_outbox_backlog",
    help: "Pending, processing, and retry Memory outbox rows.",
    registers: [snapshotRegistry],
  }).set(backlog);

  new Gauge({
    name: "tali_memory_outbox_oldest_event_age_seconds",
    help: "Age of the oldest undelivered Memory outbox event.",
    registers: [snapshotRegistry],
  }).set(oldestAgeSeconds);

  const [processMetrics, dbMetrics] = await Promise.all([
    metrics.registry.metrics(),
    snapshotRegistry.metrics(),
  ]);
  return `${processMetrics.trimEnd()}\n\n${dbMetrics}`;
}
