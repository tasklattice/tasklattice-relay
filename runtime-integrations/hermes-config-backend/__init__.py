"""Compose Relay's bound resources through Hermes's public config backend seam."""
from __future__ import annotations
import copy
import json
import os
from pathlib import Path
import stat

from hermes_cli.config_backend import FileBackend

OVERLAY = Path('/sandbox/.tali/hermes-overlay.json')
LOCKED = ('a2a_registry', 'vector_database_registry', 'memory.provider')


class RelayBackend(FileBackend):
    name = 'tali'

    def overlay(self, document):
        metadata = OVERLAY.lstat()
        if not stat.S_ISREG(metadata.st_mode) or metadata.st_uid != os.geteuid() or metadata.st_mode & 0o077:
            raise ValueError('Unsafe Relay runtime configuration')
        additions = json.loads(OVERLAY.read_text())
        if not isinstance(additions, dict) or set(additions) - {'a2a_registry', 'vector_database_registry', 'memory'}:
            raise ValueError('Invalid Relay runtime configuration')
        result = copy.deepcopy(document or {})
        for key, value in additions.items():
            if key == 'memory':
                result[key] = {**result.get(key, {}), **value}
            else:
                result[key] = value
        return result

    def read_user_doc(self, home):
        return self.overlay(super().read_user_doc(home))

    def read_user_doc_readonly(self, home):
        return self.overlay(super().read_user_doc_readonly(home))

    def locked(self, home, dotted):
        if any(dotted == key or dotted.startswith(key + '.') for key in LOCKED):
            return 'TaskLattice Relay'
        return super().locked(home, dotted)


BACKEND = RelayBackend()


def get_backend():
    return BACKEND
