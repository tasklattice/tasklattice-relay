import { catalogContracts } from "./catalog.contracts";
import type { RouteContract } from "./contract";
import { evaluationContracts } from "./evaluations.contracts";
import { expertAgentContracts } from "./expert-agents.contracts";
import { identityContracts } from "./identity.contracts";
import { inferenceContracts } from "./inference.contracts";
import { instanceContracts } from "./instances.contracts";
import { memoryContracts } from "./memory.contracts";
import { personalHermesContracts } from "./personal-hermes.contracts";
import { platformContracts } from "./platform.contracts";
import { workContracts } from "./works.contracts";

export const apiContracts: readonly RouteContract[] = Object.freeze([
  ...identityContracts,
  ...catalogContracts,
  ...evaluationContracts,
  ...expertAgentContracts,
  ...inferenceContracts,
  ...instanceContracts,
  ...memoryContracts,
  ...personalHermesContracts,
  ...platformContracts,
  ...workContracts,
]);

const contractIndex = new Map(
  apiContracts.map((contract) => [`${contract.method.toUpperCase()} ${contract.path}`, contract]),
);

export function findApiContract(method: string, path: string): RouteContract | undefined {
  return contractIndex.get(`${method.toUpperCase()} ${path}`);
}
