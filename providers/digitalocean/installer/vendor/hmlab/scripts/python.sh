#!/bin/sh
# Use Python 3 on macOS/Linux and Windows Git Bash without a python3 alias.
set -eu
for candidate in python3 python; do
  if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import sys; sys.exit(sys.version_info.major != 3)' >/dev/null 2>&1; then
    exec "$candidate" "$@"
  fi
done
if command -v py >/dev/null 2>&1 && py -3 -c 'import sys' >/dev/null 2>&1; then
  exec py -3 "$@"
fi
if [ -n "${LOCALAPPDATA:-}" ] && command -v cygpath >/dev/null 2>&1; then
  python_root=$(cygpath -u "$LOCALAPPDATA")/Programs/Python
  for candidate in "$python_root"/Python*/python.exe; do
    if [ -x "$candidate" ]; then
      exec "$candidate" "$@"
    fi
  done
fi
printf '%s\n' 'Python 3 not found. Install Python 3 and add it to PATH.' >&2
exit 1
