import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { createCspReportReceiver, inlineScriptHashes, portalPolicy, withPolicy } from '../chart/app/csp.mjs';

const page = name => gunzipSync(readFileSync(new URL('../chart/app/' + name + '.html.gz', import.meta.url))).toString('utf8');
const pages = ['index', 'login', 'projects', 'infrastructure', 'subscriptions'];

test('portal pages have no inline event handlers or javascript: URLs', () => {
  for (const name of pages) {
    assert.doesNotMatch(page(name), /<[a-z][^>]*\son[a-z]+\s*=/i, name);
    assert.doesNotMatch(page(name), /javascript:/i, name);
  }
});

test('the policy allows exactly the inline scripts the portal serves, by hash', () => {
  const hashes = inlineScriptHashes(...pages.map(page));
  const inline = pages.flatMap(name => [...page(name).matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]));
  assert.ok(inline.length >= 3);
  for (const body of inline) assert.ok(hashes.includes("'sha256-" + createHash('sha256').update(body).digest('base64') + "'"));
  const policy = portalPolicy(hashes);
  const script = policy.split('; ').find(part => part.startsWith('script-src '));
  assert.doesNotMatch(script, /unsafe-inline|unsafe-eval|\*/);
  for (const directive of ["default-src 'none'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'"])
    assert.ok(policy.includes(directive), directive);
  assert.equal(inlineScriptHashes('<script>alert(1)</script>').some(hash => hashes.includes(hash)), false);
});

const response = () => {
  const headers = {};
  return { headers, getHeader: name => headers[name.toLowerCase()], setHeader(name, value) { headers[name.toLowerCase()] = value; },
    writeHead(status, fields = {}) { for (const [k, v] of Object.entries(fields)) headers[k.toLowerCase()] = v; this.status = status; } };
};

test('HTML responses get the policy; other types and pages with their own policy keep theirs', () => {
  for (const [mode, header] of [['enforce', 'content-security-policy'], ['report-only', 'content-security-policy-report-only']]) {
    const html = response(); withPolicy(html, 'P', mode); html.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    assert.equal(html.headers[header], 'P');
  }
  const json = response(); withPolicy(json, 'P', 'enforce'); json.writeHead(200, { 'Content-Type': 'application/json' });
  assert.equal(json.headers['content-security-policy'], undefined);
  const own = response(); withPolicy(own, 'P', 'enforce');
  own.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': 'nonce-page' });
  assert.equal(own.headers['content-security-policy'], 'nonce-page');
  const off = response(); withPolicy(off, 'P', 'off'); off.writeHead(200, { 'Content-Type': 'text/html' });
  assert.equal(off.headers['content-security-policy'], undefined);
});

test('violation reports are bounded and logged only as counts', async () => {
  const logs = [];
  const { receive, flush } = createCspReportReceiver({ log: line => logs.push(JSON.parse(line)) });
  const post = async (body, type = 'application/csp-report') => {
    const res = response(); res.end = () => {};
    const req = { headers: { 'content-type': type }, async *[Symbol.asyncIterator]() { yield Buffer.from(body); } };
    await receive(req, res); return res.status;
  };
  const report = (disposition, directive) => JSON.stringify({ 'csp-report': { disposition, 'effective-directive': directive, 'document-uri': 'https://portal.example.test/setup?secret=x' } });
  assert.equal(await post(report('enforce', 'script-src-elem')), 204);
  assert.equal(await post(report('report', 'made-up')), 204);
  assert.equal(await post(report('other', 'script-src')), 400);
  assert.equal(await post(report('enforce', 'script-src'), 'application/json'), 400);
  assert.equal(await post('x'.repeat(9000)), 413);
  flush(); flush();
  assert.deepEqual(logs, [{ event: 'portal.csp.violation', counts: { 'enforce:script-src-elem': 1, 'report:other': 1 } }]);
});
