import { z } from "zod";

export const K8S_DNS_LABEL_MAX_LENGTH = 63;
export const K8S_DNS_LABEL_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
export const K8S_DNS_LABEL_HINT =
  "Must be a valid Kubernetes RFC 1123 name: lowercase letters, numbers, and hyphens (-), starting and ending with a letter or number (max 63 chars).";

export function normalizeK8sResourceName(
  value: string,
  maxLength = K8S_DNS_LABEL_MAX_LENGTH,
): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
}

export function createK8sResourceNameSchema(
  minLength = 2,
  maxLength = K8S_DNS_LABEL_MAX_LENGTH,
) {
  return z
    .string()
    .trim()
    .min(minLength, `Name must be at least ${minLength} characters.`)
    .max(maxLength, `Name must be at most ${maxLength} characters.`)
    .regex(K8S_DNS_LABEL_PATTERN, K8S_DNS_LABEL_HINT);
}

export const k8sResourceNameSchema = createK8sResourceNameSchema(
  2,
  K8S_DNS_LABEL_MAX_LENGTH,
);
