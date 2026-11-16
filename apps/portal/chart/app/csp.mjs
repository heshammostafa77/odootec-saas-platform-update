import { createHash } from 'node:crypto';

// Content-Security-Policy for the portal's own HTML pages (security finding L1).
// Inline scripts are allowed only by the SHA-256 of their exact text, computed from
// the pages the portal serves, so any injected script is refused. Pages that set
// their own policy (the Connect hand-off) keep it.
const inlineScript = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;

export function inlineScriptHashes(...pages) {
  const hashes = new Set();
  for (const page of pages) for (const [, body] of String(page).matchAll(inlineScript))
    hashes.add("'sha256-" + createHash('sha256').update(body, 'utf8').digest('base64') + "'");
  return [...hashes];
}

export function portalPolicy(hashes) {
  return [
    "default-src 'none'",
    ["script-src 'self'", ...hashes].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://avatars.githubusercontent.com",
    "font-src 'self'",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    'report-uri /__csp-report'
  ].join('; ');
}

export const cspModes = new Set(['enforce', 'report-only', 'off']);

// Adds the policy to every text/html response that does not already carry one.
export function withPolicy(res, policy, mode) {
  if (mode === 'off') return;
  const name = mode === 'report-only' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy';
  const writeHead = res.writeHead;
  res.writeHead = function (status, ...args) {
    const fields = args.find(arg => arg && typeof arg === 'object') || {};
    const type = String(fields['Content-Type'] ?? this.getHeader('Content-Type') ?? '');
    const own = Object.keys(fields).some(key => key.toLowerCase() === 'content-security-policy') ||
      this.getHeader('Content-Security-Policy');
    if (type.startsWith('text/html') && !own) this.setHeader(name, policy);
    return writeHead.call(this, status, ...args);
  };
}

const directives = new Set([
  'default-src', 'script-src', 'script-src-elem', 'script-src-attr', 'style-src', 'style-src-elem',
  'style-src-attr', 'font-src', 'img-src', 'connect-src', 'base-uri', 'form-action', 'frame-ancestors', 'object-src'
]);

// Counts browser violation reports by directive and logs the totals, never the report contents.
export function createCspReportReceiver({ log = console.info } = {}) {
  const counts = new Map();
  function flush() {
    if (!counts.size) return;
    log(JSON.stringify({ event: 'portal.csp.violation', counts: Object.fromEntries(counts) }));
    counts.clear();
  }
  async function receive(req, res) {
    const type = String(req.headers['content-type'] || '').split(';')[0].trim();
    let size = 0, body = '';
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 8192) { res.writeHead(413); return res.end(); }
      body += chunk;
    }
    let report;
    try { report = type === 'application/csp-report' ? JSON.parse(body)['csp-report'] : null; } catch { report = null; }
    if (!report || !['enforce', 'report'].includes(report.disposition) || typeof report['effective-directive'] !== 'string') {
      res.writeHead(400); return res.end();
    }
    const key = report.disposition + ':' + (directives.has(report['effective-directive']) ? report['effective-directive'] : 'other');
    counts.set(key, Math.min(1_000_000, (counts.get(key) || 0) + 1));
    res.writeHead(204); res.end();
  }
  return { receive, flush };
}
