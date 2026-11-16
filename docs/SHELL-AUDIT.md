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
- At most 500 lines or 64 KB per session, then `[input log truncated]`.
- Saved every 15 seconds and when the session ends; writes are applied in order.
- Everything typed is recorded, including answers at hidden prompts. The Shell banner tells
  the user that commands are recorded.

Read a session:

```bash
kubectl get configmap -n hmlab-projects -l hmlab.io/shell-session=true
kubectl get configmap -n hmlab-projects <shell-id> -o jsonpath='{.data.input}'
```

Records are kept when their project is deleted, so the trail survives the environment;
remove old ones by hand if needed.
