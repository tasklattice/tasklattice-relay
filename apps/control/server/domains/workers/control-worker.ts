import { startWorkWorker } from "../works/work-worker";
import { reportWorkerRuntime } from "./worker-runtime-report";
import { getWorkerConfig } from "../../infra/config/worker-config";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { prisma } from "../../infra/db/prisma";
import { PgBossControlJobQueue } from "../../infra/jobs/control-job-queue";
import {
  createStructuredLogger,
  serializeError,
} from "../../infra/observability/structured-logger";
import {
  startControlWorkerHealthServer,
  stopControlWorkerHealthServer,
  type ControlWorkerHealthState,
} from "./control-worker-health";
import { ControlWorkerTasks } from "./control-worker-tasks";

const workerId = `${hostname()}:${process.pid}:${randomUUID()}`;
const logger = createStructuredLogger("control-worker", { workerId });
const healthState: ControlWorkerHealthState = {
  queueReady: false,
  startedAt: new Date().toISOString(),
  stopping: false,
  workerId,
};

const database = prisma();
const jobs = new PgBossControlJobQueue(undefined, getWorkerConfig().role);
const healthServer = await startControlWorkerHealthServer(healthState);
let shutdownRequested!: () => void;
const shutdown = new Promise<void>((resolve) => {
  shutdownRequested = resolve;
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    if (healthState.stopping) return;
    healthState.stopping = true;
    healthState.queueReady = false;
    logger.log("info", "worker.stopping", { signal });
    shutdownRequested();
  });
}

jobs.boss.on("error", (error) => {
  logger.log("error", "queue.error", serializeError(error));
});
jobs.boss.on("warning", (warning) => {
  logger.log("warning", "queue.warning", { warning });
});

async function waitForControlDatabaseSchema(): Promise<void> {
  const deadline = Date.now() + 120_000;
  let loggedWaiting = false;
  while (!healthState.stopping) {
    try {
      const rows = await database.$queryRawUnsafe<Array<{ ready: number }>>(
        "SELECT 1 AS ready FROM tasklattice._prisma_migrations WHERE finished_at IS NOT NULL LIMIT 1",
      );
      if (rows.length > 0) return;
    } catch {
      // Schema or _prisma_migrations table is not created yet while control runs migrations.
    }
    if (Date.now() >= deadline) {
      throw new Error("Timed out waiting for control database migrations to complete.");
    }
    if (!loggedWaiting) {
      loggedWaiting = true;
      logger.log("info", "worker.waiting_for_schema", {
        reason: "Waiting for control Pod to finish Prisma database migrations.",
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

let stopWorkWorker: (() => void) | undefined;
let reportTimer: ReturnType<typeof setInterval> | undefined;
try {
  await waitForControlDatabaseSchema();
  if (healthState.stopping) {
    logger.log("info", "worker.stopped_before_start");
  } else {
    await jobs.start();
    stopWorkWorker = startWorkWorker();
    const tasks = new ControlWorkerTasks({ db: database, jobs, logger });
    const registrations = await tasks.register();
    await jobs.scheduleMaintenance();
    healthState.queueReady = true;
    await reportWorkerRuntime(healthState);
    reportTimer = setInterval(() => {
      void reportWorkerRuntime(healthState).catch((error) => logger.log("warning", "worker.report-failed", serializeError(error)));
    }, 30000);
    reportTimer.unref();
    await jobs.enqueueMaintenance("startup");
    healthState.queueReady = true;
    logger.log("info", "worker.started", {
      healthPort: getWorkerConfig().healthPort,
      registrations,
    });
    await shutdown;
  }
} catch (error) {
  process.exitCode = 1;
  logger.log("critical", "worker.failed", serializeError(error));
} finally {
  stopWorkWorker?.();
  if (reportTimer) clearInterval(reportTimer);
  healthState.stopping = true;
  healthState.queueReady = false;
  await jobs.stop(9 * 60 * 1_000).catch((error) => {
    logger.log("error", "queue.stop-failed", serializeError(error));
  });
  await stopControlWorkerHealthServer(healthServer).catch((error) => {
    logger.log("error", "health.stop-failed", serializeError(error));
  });
  await database.$disconnect();
  logger.log("info", "worker.stopped");
}
