#!/usr/bin/env python3
"""TaskLattice Project Vector Database stdio MCP Server for OpenClaw, Codex, and Claude Code."""

from __future__ import annotations

import json
import os
from pathlib import Path
import sys
from typing import Any

# Allow importing the shared client module either from the sibling copy inside the
# container (/usr/local/lib/tali/tali-vector-database-mcp) or from the repo tree.
_HERE = Path(__file__).resolve().parent
if (_HERE / "client.py").is_file():
    sys.path.insert(0, str(_HERE))
else:
    sys.path.insert(0, str(_HERE.parent / "hermes-vector-database-plugin"))

from client import (  # noqa: E402
    VectorDatabaseClientError,
    fetch_vector_database_registry,
    public_database,
    search_vector_database,
)

SERVER_INFO = {"name": "tali-vector-database", "version": "1.0.0"}
PROTOCOL_VERSION = "2024-11-05"

TOOLS = [
    {
        "name": "vector_database_list",
        "description": (
            "List the Vector Databases currently shared by this Project. Use this before "
            "searching when the relevant database is not already known."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
    },
    {
        "name": "vector_database_search",
        "description": (
            "Semantically search one Project Vector Database. Use this for questions about "
            "uploaded Project documents or Project-specific knowledge. Base the answer on "
            "returned chunks and cite their filename, page, and section when available."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "database": {
                    "type": "string",
                    "description": "Vector Database id returned by vector_database_list.",
                },
                "query": {
                    "type": "string",
                    "description": "Focused natural-language semantic search query.",
                },
                "top_k": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 50,
                    "description": "Optional maximum result count; defaults to the database setting.",
                },
            },
            "required": ["database", "query"],
            "additionalProperties": False,
        },
    },
]


def _registry() -> dict[str, Any]:
    url = os.environ.get("TALI_VECTOR_DB_REGISTRY_URL", "").strip()
    token = os.environ.get("TALI_PROJECT_RUNTIME_BRIDGE_TOKEN", "").strip()
    timeout_raw = os.environ.get("TALI_VECTOR_DB_TIMEOUT", "10").strip()
    if not url:
        raise VectorDatabaseClientError("TALI_VECTOR_DB_REGISTRY_URL is not configured")
    if not token:
        raise VectorDatabaseClientError("TALI_PROJECT_RUNTIME_BRIDGE_TOKEN is not configured")
    try:
        timeout = int(timeout_raw)
    except ValueError as exc:
        raise VectorDatabaseClientError("TALI_VECTOR_DB_TIMEOUT must be an integer") from exc
    return fetch_vector_database_registry(
        url,
        {"type": "bearer", "token": token},
        timeout,
    )


def _call_tool(name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    try:
        if name == "vector_database_list":
            payload = {
                "vector_databases": [
                    public_database(db) for db in _registry().values()
                ],
            }
            return {
                "content": [{"type": "text", "text": json.dumps(payload, ensure_ascii=False)}],
                "isError": False,
            }
        if name == "vector_database_search":
            database_id = arguments.get("database")
            if not isinstance(database_id, str) or not database_id.strip():
                raise VectorDatabaseClientError("database is required")
            db = _registry().get(database_id.strip())
            if db is None:
                raise VectorDatabaseClientError(
                    f"Unknown Project Vector Database {database_id!r}; use vector_database_list first"
                )
            payload = search_vector_database(
                db,
                arguments.get("query"),
                arguments.get("top_k"),
            )
            return {
                "content": [{"type": "text", "text": json.dumps(payload, ensure_ascii=False)}],
                "isError": False,
            }
        return {
            "content": [{"type": "text", "text": f"Unknown tool: {name}"}],
            "isError": True,
        }
    except VectorDatabaseClientError as exc:
        return {
            "content": [{"type": "text", "text": str(exc)}],
            "isError": True,
        }


def handle_request(message: dict[str, Any]) -> dict[str, Any] | None:
    method = message.get("method")
    request_id = message.get("id")
    params = message.get("params") if isinstance(message.get("params"), dict) else {}

    if method == "notifications/initialized":
        return None
    if method == "initialize":
        return {
            "jsonrpc": "2.0",
            "id": request_id,
            "result": {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {"tools": {}},
                "serverInfo": SERVER_INFO,
            },
        }
    if method == "ping":
        return {"jsonrpc": "2.0", "id": request_id, "result": {}}
    if method == "tools/list":
        return {
            "jsonrpc": "2.0",
            "id": request_id,
            "result": {"tools": TOOLS},
        }
    if method == "tools/call":
        tool_name = params.get("name", "")
        tool_args = params.get("arguments") if isinstance(params.get("arguments"), dict) else {}
        return {
            "jsonrpc": "2.0",
            "id": request_id,
            "result": _call_tool(str(tool_name), tool_args),
        }
    if request_id is None:
        return None
    return {
        "jsonrpc": "2.0",
        "id": request_id,
        "error": {"code": -32601, "message": f"Method not found: {method}"},
    }


def main() -> int:
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(message, dict):
            continue
        response = handle_request(message)
        if response is not None:
            sys.stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
            sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
