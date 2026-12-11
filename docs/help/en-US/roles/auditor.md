# Auditor guide

Review Project behavior, authorization, runtime, usage, and retained evidence without changing the system under review.

## Run an evidence review

1. **Define scope and time range.** Start with the Project, review objective, relevant actors, resources, and a bounded time window. Preserve the filters used for reproducibility. [Open Audit Logs](/__project__/audit-logs).
2. **Review both audit views.** In Control Plane, filter by actor, action, object type, and outcome. In Sandbox Runtime, filter boundary decisions by sandbox, outcome, and time range.
3. **Correlate execution evidence.** Use traces, runtime logs, configuration views, usage, and cost to test whether observed behavior matches the declared boundary. [Open Traces](/__project__/traces).
4. **Record the evidence.** Include your filters, timezone, and any gaps. The Auditor role can review audit metadata. Raw sandbox events and bulk export require additional capabilities.

## Read-only review areas

- **Resources and policies.** Inspect Agent configuration, Skills, MCP tools, Vector Databases, access policies, runtime policies, models, and routing without modifying them. [Open Access Policies](/__project__/access-policies).
- **Usage and cost.** Review attribution and data-quality signals as well as totals. An incomplete attribution chain must remain visible in the conclusion. [Open Cost](/__project__/cost).

> **Sensitive content remains bounded.** Audit access does not automatically reveal secrets, raw credentials, or every sensitive payload. Report masking as part of the evidence boundary rather than trying to bypass it.
