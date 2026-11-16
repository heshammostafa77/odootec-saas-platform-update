import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputRecorder } from '../chart/app/shell-input.mjs';
import { shellCommand } from '../chart/app/project-shell.mjs';

const clock = () => { let t = 1_000_000; return { now: () => t, advance: s => { t += s * 1000; } }; };

test('keystrokes become command lines with edits applied and timestamps', () => {
  const c = clock(), r = createInputRecorder({ now: c.now });
  r.feed('ls -la\r');
  c.advance(5);
  r.feed('psql -c "selct'); r.feed('\x7f\x7f\x7flect 1"\r');
  r.feed('rm -rf /tmp/x\x15echo safe\r');
  r.feed('sleep 100\x03');
  assert.equal(r.take(), ['+0s $ ls -la', '+5s $ psql -c "select 1"', '+5s $ echo safe', '+5s $ sleep 100^C'].join('\n'));
  assert.equal(r.take(), null, 'unchanged log is not rewritten');
});

test('arrow keys, history and Tab completion mark the line approximate', () => {
  const r = createInputRecorder({ now: () => 0 });
  r.feed('\x1b[A\r');            // history recall: final text only in the shell
  r.feed('odoo-b\tshell\r');     // Tab completion
  r.feed('cat file\x1b[D\x1b[Dx\r');
  r.feed('\x1bOA\r');
  assert.equal(r.take(), ['+0s ~ ', '+0s ~ odoo-bshell', '+0s ~ cat filex', '+0s ~ '].join('\n'));
});

test('pasted multi-line input, unsubmitted text and Ctrl-D are kept', () => {
  const r = createInputRecorder({ now: () => 0 });
  r.feed('echo one\necho two\nhalf typ');
  r.feed('\x04');
  assert.equal(r.take(true), ['+0s $ echo one', '+0s $ echo two', '+0s $ half typ [not submitted]'].join('\n'));
  const d = createInputRecorder({ now: () => 0 }); d.feed('\x04');
  assert.equal(d.take(true), '+0s $ ^D');
});

test('the log is bounded by lines and bytes and says when it was cut', () => {
  const byLines = createInputRecorder({ now: () => 0, maxLines: 3 });
  for (let i = 0; i < 10; i++) byLines.feed('cmd' + i + '\r');
  assert.deepEqual(byLines.take().split('\n'), ['+0s $ cmd0', '+0s $ cmd1', '+0s $ cmd2', '[input log truncated]']);
  const byBytes = createInputRecorder({ now: () => 0, maxBytes: 1000 });
  for (let i = 0; i < 100; i++) byBytes.feed('x'.repeat(100) + '\r');
  const log = byBytes.take();
  assert.ok(Buffer.byteLength(log) <= 1000 + 30);
  assert.ok(log.endsWith('[input log truncated]'));
  const long = createInputRecorder({ now: () => 0 }); long.feed('y'.repeat(10000) + '\r');
  assert.equal(long.take().length, '+0s $ '.length + 4096);
});

test('the Shell banner tells the user that commands are recorded', () => {
  const [, , script] = shellCommand({ project: 'p', branch: 'PRD', production: true, version: '20.0', addons: '/a' });
  assert.match(script, /Commands typed in this session are recorded in its audit log/);
});
