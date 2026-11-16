// Rebuilds typed Shell input into command lines for the session audit record (security
// finding L3). Kubernetes API audit logs do not capture exec input, so this is the only
// record of what was typed. It is bounded per session. Lines edited with arrow keys,
// history or Tab completion are marked "~" because their final text exists only in the
// remote shell. Everything typed is recorded, including answers at hidden prompts.
export function createInputRecorder({ maxLines = 500, maxBytes = 65536, now = Date.now } = {}) {
  const started = now();
  const lines = [];
  let line = '', approximate = false, bytes = 0, truncated = false, dirty = false, escape = 0;

  function commit(text, mark = approximate ? '~' : '$') {
    if (truncated) return;
    const entry = '+' + Math.round((now() - started) / 1000) + 's ' + mark + ' ' + text;
    const size = Buffer.byteLength(entry) + 1;
    if (lines.length >= maxLines || bytes + size > maxBytes) {
      lines.push('[input log truncated]');
      truncated = dirty = true;
      return;
    }
    lines.push(entry); bytes += size; dirty = true;
  }

  function feed(data) {
    for (const char of String(data)) {
      const code = char.codePointAt(0);
      if (escape === 1) { escape = char === '[' || char === 'O' ? 2 : 0; approximate = true; continue; }
      if (escape === 2) { if (code >= 0x40 && code <= 0x7e) escape = 0; continue; }
      if (char === '\x1b') { escape = 1; continue; }
      if (char === '\r' || char === '\n') { if (line || approximate) commit(line); line = ''; approximate = false; continue; }
      if (char === '\x7f' || char === '\b') { line = [...line].slice(0, -1).join(''); continue; }
      if (char === '\x15') { line = ''; continue; }
      if (char === '\x03') { commit(line + '^C'); line = ''; approximate = false; continue; }
      if (char === '\x04') { if (!line) commit('^D'); continue; }
      if (char === '\t' || code < 0x20) { approximate = true; continue; }
      if (line.length < 4096) line += char;
    }
  }

  // Returns the log when it changed since the last call, otherwise null.
  function take(final = false) {
    if (final && (line || approximate)) { commit(line + ' [not submitted]'); line = ''; approximate = false; }
    if (!dirty) return null;
    dirty = false;
    return lines.join('\n');
  }

  return { feed, take };
}
