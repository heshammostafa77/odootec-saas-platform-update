// Rebuilds typed Shell input into command lines for the session audit record (security
// finding L3). Kubernetes API audit logs do not capture exec input, so this is the only
// record of what was typed. It is bounded per session. Lines edited with arrow keys,
// history or Tab completion are marked "~" because their final text exists only in the
// remote shell.
// Input the terminal did not echo back (answers at hidden prompts such as psql, sudo or
// getpass passwords) is never recorded (HMLAB review 2026-11-28): a line is kept only once
// its last typed characters have appeared in the shell's output since it was started.
// Until then it waits up to settleMs; a line still not echoed is replaced by HIDDEN. Text
// pasted with its Enter in one go is echoed after the Enter, which is why lines wait.
export const HIDDEN = '[input not shown on screen; not recorded]';
const TAIL = 8, OUTPUT_KEPT = 65536;
const strip = text => text
  .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
  .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
  .replace(/\x1b[@-_]/g, '')
  .replace(/[\x00-\x1f\x7f]/g, '');

export function createInputRecorder({ maxLines = 500, maxBytes = 65536, now = Date.now, settleMs = 2000 } = {}) {
  const started = now();
  const lines = [], pending = [];
  const decoder = new TextDecoder('utf-8');
  let line = '', tail = '', from = 0, fresh = true, approximate = false, cut = false, bytes = 0, truncated = false, dirty = false, escape = 0;
  let output = '', base = 0; // stripped output; output[0] is at absolute position base

  function write(at, text) {
    if (truncated) return;
    const entry = '+' + Math.round((at - started) / 1000) + 's ' + text;
    const size = Buffer.byteLength(entry) + 1;
    if (lines.length >= maxLines || bytes + size > maxBytes) {
      lines.push('[input log truncated]');
      truncated = dirty = true;
      return;
    }
    lines.push(entry); bytes += size; dirty = true;
  }
  const echoed = entry => !entry.tail || output.slice(Math.max(0, entry.from - base)).includes(entry.tail);
  function settle(final) {
    while (pending.length) {
      const entry = pending[0], shown = echoed(entry);
      if (!shown && !final && now() - entry.at < settleMs) break;
      pending.shift();
      write(entry.at, shown ? entry.mark + ' ' + entry.text : '? ' + HIDDEN);
    }
  }
  function commit(text, mark = approximate ? '~' : '$') {
    pending.push({ text: cut ? text + ' [line truncated]' : text, mark, tail, from, at: now() });
    fresh = true; cut = false;
    settle(false);
  }

  function feed(data) {
    for (const char of String(data)) {
      if (fresh) { from = base + output.length; tail = ''; fresh = false; }
      const code = char.codePointAt(0);
      if (escape === 1) { escape = char === '[' || char === 'O' ? 2 : 0; approximate = true; continue; }
      if (escape === 2) { if (code >= 0x40 && code <= 0x7e) escape = 0; continue; }
      if (char === '\x1b') { escape = 1; continue; }
      if (char === '\r' || char === '\n') { if (line || approximate) commit(line); else fresh = true; line = ''; approximate = false; continue; }
      if (char === '\x7f' || char === '\b') { line = [...line].slice(0, -1).join(''); continue; }
      if (char === '\x15') { line = ''; cut = false; fresh = true; continue; }
      if (char === '\x03') { commit(line + '^C'); line = ''; approximate = false; continue; }
      if (char === '\x04') { if (!line) commit('^D'); continue; }
      if (char === '\t' || code < 0x20) { approximate = true; continue; }
      // Beyond the per-line cap the rest still reaches the shell, so the line is marked "~" and
      // " [line truncated]" (security audit 2026-11-28): the record never looks complete when it is not.
      if (line.length < 4096) line += char; else if (!cut) { cut = true; approximate = true; }
      tail = [...tail + char].slice(-TAIL).join('');
    }
  }

  // Shell output (stdout and stderr bytes), used only to tell echoed input from hidden input.
  function shown(data) {
    output += strip(typeof data === 'string' ? data : decoder.decode(data, { stream: true }));
    if (output.length > OUTPUT_KEPT) { const drop = output.length - OUTPUT_KEPT; output = output.slice(drop); base += drop; }
    settle(false);
  }

  // Returns the log when it changed since the last call, otherwise null.
  function take(final = false) {
    if (final && (line || approximate)) { commit(line + ' [not submitted]'); line = ''; approximate = false; }
    settle(final);
    if (!dirty) return null;
    dirty = false;
    return lines.join('\n');
  }

  // True once the record reached its line or byte cap: the Shell ends the session then (security audit
  // 2026-11-28), so nothing is typed that the record cannot hold.
  // Pending lines count too (audit run 3): one large paste must not reach the shell beyond the cap.
  const full = () => truncated || lines.length + pending.length > maxLines ||
    bytes + pending.reduce((n, e) => n + Buffer.byteLength(e.text) + 16, 0) > maxBytes;

  return { feed, output: shown, take, full };
}
