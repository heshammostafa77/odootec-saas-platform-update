"""Conservative snapshot budget; recovery files are removed only by the explicit prune() policy."""
import os
from pathlib import Path

def check_space(directory, database_bytes, budget_bytes, available_bytes=None):
    # Two database sizes covers dump/WAL/temporary headroom conservatively.
    required = max(64 * 1024 * 1024, int(database_bytes) * 2)
    used = sum(p.stat().st_size for p in Path(directory).iterdir() if p.is_file())
    free = available_bytes
    if free is None:
        stat = os.statvfs(directory)
        free = stat.f_bavail * stat.f_frsize
    if used + required > budget_bytes:
        raise RuntimeError('Rollback volume budget is insufficient for another snapshot. Review retained snapshots or increase storage; existing recovery files were preserved.')
    if free < required:
        raise RuntimeError('The rollback filesystem has insufficient free space for a safe snapshot.')

def prune(directory, keep):
    """Keep the newest keep-1 rollback dumps before a new one is written; drop leftover check files.

    Only used when every Production rollout also writes an off-node pre-update backup."""
    files = [p for p in Path(directory).iterdir() if p.is_file()]
    dumps = sorted((p for p in files if p.name.endswith('-production.dump')), key=lambda p: p.stat().st_mtime, reverse=True)
    stale = [p for p in files if p.name.endswith(('-check.dump', '-check.tmp', '-production.tmp', '-restore.list'))]
    for path in dumps[max(0, keep - 1):] + stale:
        path.unlink()
    return [path.name for path in dumps[max(0, keep - 1):] + stale]
