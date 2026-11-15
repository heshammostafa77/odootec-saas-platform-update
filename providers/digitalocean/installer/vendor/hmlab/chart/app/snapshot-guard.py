"""Conservative snapshot budget; does not remove existing recovery files."""
import os
from pathlib import Path

def check_space(directory, database_bytes, budget_bytes, reserve_bytes, available_bytes=None):
    # Two database sizes covers dump/WAL/temporary headroom conservatively.
    required = max(64 * 1024 * 1024, int(database_bytes) * 2)
    used = sum(p.stat().st_size for p in Path(directory).iterdir() if p.is_file())
    free = available_bytes
    if free is None:
        stat = os.statvfs(directory)
        free = stat.f_bavail * stat.f_frsize
    if used + required > budget_bytes:
        raise RuntimeError('Rollback volume budget is insufficient for another snapshot. Review retained snapshots or increase storage; existing recovery files were preserved.')
    if free < reserve_bytes + required:
        raise RuntimeError('Worker disk headroom is insufficient for a safe snapshot. Free or expand storage; existing recovery files were preserved.')
