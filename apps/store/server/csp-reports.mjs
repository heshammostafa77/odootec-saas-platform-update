const directives = new Set([
  'default-src', 'script-src', 'script-src-elem', 'script-src-attr',
  'style-src', 'style-src-elem', 'style-src-attr', 'font-src', 'img-src',
  'connect-src', 'base-uri', 'form-action', 'frame-ancestors', 'object-src'
]);

export function createCspReportReceiver({ log = console.info } = {}) {
  const counts = new Map();
  function flush() {
    if (!counts.size) return;
    log(JSON.stringify({ event: 'store.csp.violation', counts: Object.fromEntries(counts) }));
    counts.clear();
  }
  function receive(req, res) {
    const report = req.body?.['csp-report'];
    if (!report || !['enforce', 'report'].includes(report.disposition) || typeof report['effective-directive'] !== 'string') {
      return res.status(400).end();
    }
    const directive = report.disposition + ':' + (directives.has(report['effective-directive']) ? report['effective-directive'] : 'other');
    counts.set(directive, Math.min(1_000_000, (counts.get(directive) || 0) + 1));
    res.status(204).end();
  }
  return { receive, flush };
}
