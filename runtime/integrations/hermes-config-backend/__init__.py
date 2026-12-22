"""Compose Relay's bound resources through Hermes's public config backend seam."""
from __future__ import annotations
import copy
from dataclasses import replace
import json
import os
from pathlib import Path
import stat

from hermes_cli.config_backend import FileBackend

OVERLAY = Path('/sandbox/.tali/hermes-overlay.json')
MERGED_SECTIONS = ('memory', 'web')
ALLOWED_OVERLAY_KEYS = frozenset({
    'a2a_registry',
    'vector_database_registry',
    'memory',
    'mcp_servers',
    'web',
})
LOCKED = (
    'a2a_registry',
    'vector_database_registry',
    'memory.provider',
    'mcp_servers',
    'web.keyless_fallback',
)


def _is_locked_key(dotted):
    return any(dotted == key or dotted.startswith(key + '.') for key in LOCKED)


def _user_document(document, stored, additions):
    # Hermes saves the effective document. Keep runtime URLs and credentials out
    # of the user layer: the flow-style YAML writer can emit unquoted '?' URLs.
    result = dict(document)
    for key, value in additions.items():
        if key in MERGED_SECTIONS and isinstance(result.get(key), dict):
            section = {k: v for k, v in result[key].items() if k not in value}
            previous = stored.get(key)
            if isinstance(previous, dict):
                section.update({k: previous[k] for k in value if k in previous})
            if section or isinstance(previous, dict):
                result[key] = section
                continue
        if key in stored:
            result[key] = stored[key]
        else:
            result.pop(key, None)
    return result


class RelayBackend(FileBackend):
    name = 'tali'

    def _load_overlay(self):
        metadata = OVERLAY.lstat()
        if not stat.S_ISREG(metadata.st_mode) or metadata.st_uid != os.geteuid() or metadata.st_mode & 0o077:
            raise ValueError('Unsafe Relay runtime configuration')
        additions = json.loads(OVERLAY.read_text())
        if not isinstance(additions, dict) or set(additions) - ALLOWED_OVERLAY_KEYS:
            raise ValueError('Invalid Relay runtime configuration')
        return additions

    def overlay(self, document):
        additions = self._load_overlay()
        result = copy.deepcopy(document or {})
        for key, value in additions.items():
            if key in MERGED_SECTIONS:
                existing = result.get(key)
                base = existing if isinstance(existing, dict) else {}
                result[key] = {**base, **copy.deepcopy(value)}
            else:
                result[key] = copy.deepcopy(value)
        return result

    def read_user_doc(self, home):
        return self.overlay(super().read_user_doc(home))

    def read_user_doc_readonly(self, home):
        return self.overlay(super().read_user_doc_readonly(home))

    def write_changes(self, home, changes):
        additions = self._load_overlay()
        for key in (changes.set or {}):
            if _is_locked_key(key):
                raise PermissionError(f"Setting '{key}' is managed by TaskLattice Relay")
        for key in (changes.unset or ()):
            if _is_locked_key(key):
                raise PermissionError(f"Setting '{key}' is managed by TaskLattice Relay")
        if changes.document is not None:
            if 'mcp_servers' in additions:
                incoming_mcp = changes.document.get('mcp_servers') or {}
                if incoming_mcp != additions['mcp_servers']:
                    raise PermissionError('MCP servers are managed by TaskLattice Relay')
            if 'web' in additions and 'keyless_fallback' in additions['web']:
                incoming_web = changes.document.get('web')
                if isinstance(incoming_web, dict) and 'keyless_fallback' in incoming_web:
                    if incoming_web['keyless_fallback'] != additions['web']['keyless_fallback']:
                        raise PermissionError("Setting 'web.keyless_fallback' is managed by TaskLattice Relay")
            try:
                stored = super().read_user_doc(home) or {}
            except FileNotFoundError:
                stored = {}
            changes = replace(changes, document=_user_document(changes.document, stored, additions))
        super().write_changes(home, changes)

    def locked(self, home, dotted):
        if _is_locked_key(dotted):
            return 'TaskLattice Relay'
        return super().locked(home, dotted)


BACKEND = RelayBackend()


def get_backend():
    return BACKEND
