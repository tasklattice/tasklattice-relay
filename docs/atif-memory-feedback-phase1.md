# Phase 1 Design: Human Feedback, Memory Correction Loop & ATIF v1.2 Trajectory Assets

## 1. Objective

Capture high-signal human feedback (`up` / `down`, structured tags, and natural-language
corrections) directly inside Personal Hermes conversations and connect each rated turn to
two complementary loops:

1. **Fast Loop (Immediate Behavioral Improvement via Durable Memory):**
   - Negative feedback with a correction note can be retained immediately into the
     instance's Hindsight Durable Memory as a tagged corrective lesson
     (`feedback:correction`), helping the Agent avoid repeating the same mistake on the
     next turn without retraining model weights.
   - Positive feedback can optionally record a verified pattern (`feedback:positive`).
2. **Slow Loop (Compliant Evaluation & RL Data Assets in ATIF v1.2):**
   - Every rated conversation turn is persisted as a structured **ATIF v1.2 (Agent
     Trajectory Interchange Format)** snapshot alongside the exact `modelRoutingId`,
     tool-call steps, and `recalledMemories` active at inference time (eliminating
     train-serve context skew).
   - Trajectories inherit Relay's existing Memory governance model: RBAC-scoped review
     (`CAP_AGENT_MEMORY_CONTENT_VIEW` / `WRITE`), secret/PII redaction, approval gating
     (`pending` -> `approved` / `excluded`), purge cascade (`CAP_AGENT_MEMORY_CONTENT_PURGE`),
     and audited export (`CAP_AGENT_MEMORY_EXPORT`) in `atif-jsonl` and `dpo-pairs`
     formats compatible with NVIDIA NeMo Fabric / Harbor / NeMo RL pipelines.

## 2. Data Model (`tasklattice.agent_trajectories`)

Each row represents one uniquely keyed conversation turn (`project_id, session_id, message_key`):

| Column | Type | Purpose |
| --- | --- | --- |
| `id` | `text PK` | Canonical trajectory ID (`trj_<uuid>`) |
| `project_id` | `text FK` | Owning Project (`projects.id`, `ON DELETE CASCADE`) |
| `memory_id` | `text?` | Linked Durable Memory ID (`durable_memories.id`) |
| `instance_id` | `text` | Agent instance ID (`ti-...`) |
| `user_id` | `text` | End user who owned the conversation |
| `session_id` | `text` | Hermes session ID (`relay-works-...`) |
| `message_key` | `text` | Message identifier within the session |
| `model_routing_id` | `text?` | Project Model Routing used for the turn |
| `model_alias` | `text?` | Resolved LiteLLM alias (`tali-routing-...`) |
| `user_prompt` | `text` | User message for the turn |
| `assistant_reply` | `text` | Assistant output for the turn |
| `recalled_memories` | `jsonb` | Snapshot of recalled Memory items for context fidelity |
| `steps` | `jsonb` | Ordered ATIF v1.2 steps (`thinking`, `tool_call`, `assistant`) |
| `feedback_rating` | `text?` | `"up"` or `"down"` |
| `feedback_tags` | `jsonb` | Array of structured labels (e.g. `wrong_tool`, `inaccurate`) |
| `feedback_note` | `text?` | Human correction / preferred response guidance |
| `feedback_by_user_id` | `text?` | User who submitted feedback |
| `feedback_at` | `timestamptz?` | Timestamp of last feedback update |
| `synced_to_memory` | `boolean` | Whether a lesson was retained into Hindsight Memory |
| `memory_document_id` | `text?` | Retained Memory document ID (`feedback:<trajectory_id>`) |
| `curation_status` | `text` | `"pending"` \| `"approved"` \| `"excluded"` |
| `curated_by` | `text?` | Reviewer/Admin who curated the trajectory |
| `curated_at` | `timestamptz?` | Timestamp of curation decision |
| `curated_note` | `text?` | Optional reviewer note |
| `redacted` | `boolean` | Whether secret/PII redaction has been applied |
| `created_at` / `updated_at` | `timestamptz` | Audit timestamps |

## 3. ATIF v1.2 Export Shape

Each line of an exported `atif-jsonl` file conforms to an ATIF v1.2-aligned envelope:

```json
{
  "schema_version": "ATIF-v1.2",
  "trajectory_id": "trj_...",
  "session_id": "relay-works-...",
  "project_id": "tp-...",
  "agent": {
    "platform": "hermes",
    "instance_id": "ti-...",
    "model_routing_id": "...",
    "model_alias": "tali-routing-..."
  },
  "context": {
    "memory_id": "mem-...",
    "recalled_memories": []
  },
  "steps": [
    { "step_id": 1, "source": "user", "message": "..." },
    { "step_id": 2, "source": "agent", "reasoning_content": "...", "tool_calls": [...], "message": "..." }
  ],
  "feedback": {
    "rating": "down",
    "tags": ["wrong_tool"],
    "correction": "...",
    "synced_to_memory": true
  },
  "reward": 0.0,
  "compliance": {
    "curation_status": "approved",
    "redacted": true,
    "curated_at": "2026-12-09T..."
  }
}
```

When `format: "dpo-pairs"` is selected, approved negative trajectories with human
corrections emit `{ prompt, chosen, rejected, metadata }` JSONL pairs ready for offline
preference tuning (DPO / GRPO) or regression evaluation.

## 4. API Surface & Authorization

### User Portal (Personal Hermes, `ROLE_USER` + `CAP_PROJECT_VIEW`)
- `GET /api/v1/projects/:projectId/personal-hermes/conversations/:conversationId/feedback`
- `POST /api/v1/projects/:projectId/personal-hermes/conversations/:conversationId/feedback`

### Memory Governance & Compliance Export
- `GET /api/v1/projects/:projectId/memories/:memoryId/trajectories` (`CAP_AGENT_MEMORY_CONTENT_VIEW`)
- `PATCH /api/v1/projects/:projectId/memories/:memoryId/trajectories/:trajectoryId` (`CAP_AGENT_MEMORY_CONTENT_WRITE`)
- `DELETE /api/v1/projects/:projectId/memories/:memoryId/trajectories/:trajectoryId` (`CAP_AGENT_MEMORY_CONTENT_PURGE`)
- `POST /api/v1/projects/:projectId/memories/:memoryId/trajectories/export` (`CAP_AGENT_MEMORY_EXPORT`)

## 5. Compliance Guarantees

1. **Redaction-by-default on export**: Exported ATIF/DPO lines always pass through
   deterministic secret/PII scrubbing (Bearer tokens, API keys, private keys, emails).
2. **Approval gate**: Export defaults to `curation_status = "approved"` only so raw
   unreviewed production turns cannot leak into training datasets.
3. **Purge cascade**: Deleting or purging a Durable Memory cascades and deletes its
   linked `agent_trajectories` records.
