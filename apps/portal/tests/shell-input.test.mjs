import test from 'node:test';
import assert from 'node:assert/strict';
import { HIDDEN, createInputRecorder } from '../chart/app/shell-input.mjs';
import { shellCommand } from '../chart/app/project-shell.mjs';

// Types like a terminal with echo on: the shell writes the typed characters back.
const echo = r => data => { r.feed(data); r.output(data); };
const clock = () => { let t = 1_000_000; return { now: () => t, advance: s => { t += s * 1000; } }; };

test('keystrokes become command lines with edits applied and timestamps', () => {
  const c = clock(), r = createInputRecorder({ now: c.now }), type = echo(r);
  type('ls -la\r');
  c.advance(5);
  type('psql -c "selct'); type('\x7f\x7f\x7flect 1"\r');
  type('rm -rf /tmp/x\x15echo safe\r');
  type('sleep 100\x03');
  assert.equal(r.take(), ['+0s $ ls -la', '+5s $ psql -c "select 1"', '+5s $ echo safe', '+5s $ sleep 100^C'].join('\n'));
  assert.equal(r.take(), null, 'unchanged log is not rewritten');
});

test('arrow keys, history and Tab completion mark the line approximate', () => {
  const r = createInputRecorder({ now: () => 0 }), type = echo(r);
  type('\x1b[A\r');            // history recall: final text only in the shell
  type('odoo-b\tshell\r');     // Tab completion
  type('cat file\x1b[D\x1b[Dx\r');
  type('\x1bOA\r');
  assert.equal(r.take(), ['+0s ~ ', '+0s ~ odoo-bshell', '+0s ~ cat filex', '+0s ~ '].join('\n'));
});

test('pasted multi-line input, unsubmitted text and Ctrl-D are kept', () => {
  const r = createInputRecorder({ now: () => 0 }), type = echo(r);
  type('echo one\necho two\nhalf typ');
  type('\x04');
  assert.equal(r.take(true), ['+0s $ echo one', '+0s $ echo two', '+0s $ half typ [not submitted]'].join('\n'));
  const d = createInputRecorder({ now: () => 0 }); echo(d)('\x04');
  assert.equal(d.take(true), '+0s $ ^D');
});

test('the log is bounded by lines and bytes and says when it was cut', () => {
  const byLines = createInputRecorder({ now: () => 0, maxLines: 3 });
  for (let i = 0; i < 10; i++) echo(byLines)('cmd' + i + '\r');
  assert.deepEqual(byLines.take().split('\n'), ['+0s $ cmd0', '+0s $ cmd1', '+0s $ cmd2', '[input log truncated]']);
  const byBytes = createInputRecorder({ now: () => 0, maxBytes: 1000 });
  for (let i = 0; i < 100; i++) echo(byBytes)('x'.repeat(100) + '\r');
  const log = byBytes.take();
  assert.ok(Buffer.byteLength(log) <= 1000 + 30);
  assert.ok(log.endsWith('[input log truncated]'));
  const long = createInputRecorder({ now: () => 0 }); echo(long)('y'.repeat(10000) + '\r');
  assert.equal(long.take(), '+0s ~ ' + 'y'.repeat(4096) + ' [line truncated]');
});

test('the Shell banner tells the user that commands are recorded', () => {
  const [, , script] = shellCommand({ project: 'p', branch: 'PRD', production: true, version: '20.0', addons: '/a' });
  assert.match(script, /Commands typed in this session are recorded in its audit log/);
});

// HMLAB review 2026-11-28: answers at hidden prompts must never reach the session record.
test('input the terminal does not echo (hidden password prompts) is not recorded', () => {
  const c = clock(), r = createInputRecorder({ now: c.now }), secret = 'S3cret-Passw0rd!';
  r.feed('psql\r'); r.output('psql\r\n');
  r.output('Password for user odoo: ');
  for (const ch of secret) r.feed(ch);            // no echo while typing
  r.feed('\r'); r.output('\r\npsql (17.2)\nodoo=> ');
  c.advance(3);
  r.feed('half-typed-secret'); r.feed('\x03');      // abandoned at a hidden prompt
  c.advance(3);
  r.feed('another-secret');                        // still at a hidden prompt when the session ends
  const log = r.take(true);
  assert.equal(log, ['+0s $ psql', '+0s ? ' + HIDDEN, '+3s ? ' + HIDDEN, '+6s ? ' + HIDDEN].join('\n'));
  for (const text of [secret, 'S3cret', 'Passw0rd', 'half-typed', 'another']) assert.ok(!log.includes(text), text);
});

test('pasted text is echoed after its Enter and is still recorded; lines wait for the echo', () => {
  const c = clock(), r = createInputRecorder({ now: c.now });
  r.feed('echo one\recho two\r');
  assert.equal(r.take(), null, 'nothing is written before the echo or the wait ends');
  r.output('echo one\r\none\r\n$ echo two\r\ntwo\r\n');
  assert.equal(r.take(), ['+0s $ echo one', '+0s $ echo two'].join('\n'));
});

test('a line never echoed is dropped once the wait ends; output escapes and colours do not hide the echo', () => {
  const c = clock(), r = createInputRecorder({ now: c.now, settleMs: 2000 });
  r.feed('hidden-answer\r');
  c.advance(1); assert.equal(r.take(), null);
  c.advance(2); assert.equal(r.take(), '+0s ? ' + HIDDEN);
  r.feed('ls --color\r'); r.output('\x1b[?2004l\x1b[35mls\x1b[0m --co'); r.output(Buffer.from('lor\r\n'));
  assert.match(r.take(), /\$ ls --color$/);
  const u = createInputRecorder({ now: () => 0 }), word = 'h\u00e9llo-w\u00f6rld';
  u.feed(word + '\r'); const bytes = Buffer.from(word);
  u.output(bytes.subarray(0, 2)); u.output(bytes.subarray(2));   // a multi-byte character split across chunks
  assert.equal(u.take(), '+0s $ ' + word);
});

test('the Shell banner says hidden input such as passwords is not recorded', () => {
  const [, , script] = shellCommand({ project: 'p', branch: 'PRD', production: true, version: '20.0', addons: '/a' });
  assert.match(script, /Input not shown on screen, such as passwords, is not recorded/);
});

// Security audit 2026-11-28: a command hidden behind a long padding prefix must not look recorded.
test('a line longer than the cap is marked approximate and truncated, never as a complete typed line', () => {
  const r = createInputRecorder({ now: () => 0 }), line = 'echo ok' + ' '.repeat(5000) + '; id';
  r.feed(line.slice(0, 8192)); r.feed(line.slice(8192) + '\r'); r.output(line + '\r\n');
  r.feed('ls\r'); r.output('ls\r\n');
  const log = r.take(true).split('\n');
  assert.match(log[0], /^\+0s ~ echo ok {4089} \[line truncated\]$/);
  assert.ok(!log[0].startsWith('+0s $'), 'not marked as a faithful typed line');
  assert.equal(log[1], '+0s $ ls', 'the next line is recorded normally');
  const u = createInputRecorder({ now: () => 0 }); echo(u)('z'.repeat(5000) + '\x15ls\r');
  assert.equal(u.take(), '+0s ~ ls', 'Ctrl-U clears the cut; the earlier overflow still marks the line approximate');
});

test('full() turns true only when the record reaches its cap, so the Shell can end the session', () => {
  const r = createInputRecorder({ now: () => 0, maxLines: 2 });
  echo(r)('one\r'); echo(r)('two\r');
  assert.equal(r.full(), false);
  echo(r)('three\r');
  assert.equal(r.full(), true);
});

test('the Shell ends the session when the record is full or cannot be saved', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../chart/app/project-shell.mjs', import.meta.url), 'utf8');
  assert.match(source, /recorder\.feed\(data\.data\);if\(recorder\.full\(\)\)return stop\(/, 'checked before the input reaches the shell');
  assert.match(source, /Session audit record could not be saved/);
  assert.match(source, /'Shell audit record','failed'/);
});

test('a burst of lines not yet echoed counts toward the cap, so it never reaches the shell beyond it (audit run 3)', () => {
  const r = createInputRecorder({ now: () => 0, maxLines: 3 });
  r.feed('a\rb\rc\r');
  assert.equal(r.full(), false, 'exactly at the cap is still recordable');
  r.feed('d\r');
  assert.equal(r.full(), true, 'the fourth pending line would not fit');
  const bytes = createInputRecorder({ now: () => 0, maxBytes: 100 });
  bytes.feed('x'.repeat(200) + '\r');
  assert.equal(bytes.full(), true);
});
