# Shell audit (security finding L3)

Each administrator Shell session writes a ConfigMap `shell-<id>` in the projects namespace
(labels `hmlab.io/shell-session=true`, `hmlab.io/project=<environment>`):

| Key | Content |
| --- | --- |
| `project`, `branch`, `pod`, `owner` | who opened it and where |
| `startedAt`, `endedAt`, `state`, `reason` | lifetime and why it ended |
| `input` | typed command lines, `+<seconds> <mark> <line>` |

`input` is rebuilt from keystrokes by the portal (`apps/portal/chart/app/shell-input.mjs`)
because Kubernetes API audit logs do not record exec input:

- `$` marks a line as typed. `~` marks a line edited with arrow keys, history or Tab
  completion, whose final text exists only in the remote shell, so the record is approximate.
- `^C` and `^D` are kept; text not submitted when the session ends gets `[not submitted]`.
- At most 500 lines or 64 KB per session, then `[input log truncated]`. A single line keeps its first
  4,096 characters; a longer line is marked `~` and ends with `[line truncated]` (security audit,
  2026-11-28), because the rest still reaches the shell.
- At the 500-line or 64 KB cap the session ends ("Session audit record is full; reconnect to continue"), so nothing
  is typed that the record cannot hold; a new session starts a new record (security audit, 2026-11-28).
- Saved every 15 seconds and when the session ends; writes are applied in order. If a save fails, the session
  ends, the portal log shows `Shell audit record: <id> save failed`, and the project Audit Logs get a failed
  "Shell audit record" entry.
- **Input the terminal does not echo is never recorded** (HMLAB review, 2026-11-28). Answers at
  hidden prompts (psql, sudo or getpass passwords) appear as `? [input not shown on screen; not
  recorded]`. A line is kept only once its last 8 typed characters have appeared in the shell's
  output since the line started; it waits up to 2 seconds for that, because pasted text is
  echoed after its Enter. A line still not echoed by then, or when the session ends, is replaced.
  Before this fix (portal up to platform-setup revision 319) everything typed was recorded,
  including hidden answers. On 2026-11-28 the `input` field was removed from those older records
  (each carries `inputRemoved` instead).
- The Shell banner says that commands are recorded and that hidden input such as passwords is not.

Read a session:

```bash
kubectl get configmap -n hmlab-projects -l hmlab.io/shell-session=true
kubectl get configmap -n hmlab-projects <shell-id> -o jsonpath='{.data.input}'
```

Records are kept when their project is deleted, so the trail survives the environment. The
portal deletes records older than **90 days** (like the Audit Logs): a minute after start, then
hourly, only `shell-<24 hex>` names, with a uid precondition, never a session still open.
