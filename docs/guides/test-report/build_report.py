#!/usr/bin/env python3
"""Build "OdooTec Projects Portal Tests" (HTML, then PDF through headless Chromium).

    python3 docs/guides/test-report/build_report.py [out.pdf]

Inputs (all in this folder): tests.py (every test, its plain-language scenario, steps and result), data/builds.json and
data/imports.json (build and restore records exported from the cluster), data/probe-*.json / *.log (Production availability
probes, every 2 s), shots/ (Claude in Chrome screenshots). No network access, no secrets.
"""
import base64, html, json, os, shutil, subprocess, sys
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import tests as T  # noqa: E402

esc = html.escape
def t(x): return datetime.fromisoformat(x.replace('Z', '+00:00'))
BUILDS = json.load(open(HERE / 'data/builds.json'))
IMPORTS = {i['restored'] + '@' + i['createdAt'][:13]: i for i in json.load(open(HERE / 'data/imports.json'))}
IMPORT_LIST = json.load(open(HERE / 'data/imports.json'))

def build(branch, sha, nth=-1):
    m = [b for b in BUILDS if b['branch'] == branch and b['sha'].startswith(sha)]
    return m[nth] if m else None
def total(b): return (t(b['updatedAt']) - t(b['createdAt'])).total_seconds()

# ---------- phases ----------
CAT = {'queued': 'wait', 'copying': 'wait', 'checking': 'checks', 'checked': 'checks', 'validating': 'checks',
       'quiescing': 'protect', 'backing_up': 'protect', 'refreshing': 'protect', 'ready': 'wait',
       'upgrading': 'prepare', 'applying': 'restore', 'restoring': 'restore', 'recovering': 'restore',
       'deploying': 'rollout', 'starting': 'rollout', 'committing': 'rollout'}
CATS = [('wait', 'Queue / waiting', '#b5b3ab'), ('checks', 'Checks on a throwaway copy', '#2a78d6'),
        ('protect', 'Backup (and maintenance stop)', '#eb6834'), ('prepare', 'Prepare / upgrade', '#6250d6'),
        ('restore', 'Restore', '#d03b3b'), ('rollout', 'Start + readiness', '#1baf7a')]
COLOR = {k: c for k, _, c in CATS}
END = {'succeeded': ('Deployed', '#0ca30c', '✓'), 'failed': ('Stopped', '#d03b3b', '✕'), 'superseded': ('Superseded', '#898781', '↷'),
       'rolled_back': ('Rolled back', '#d03b3b', '↺'), 'completed': ('Completed', '#0ca30c', '✓')}

def segments(h, end_at):
    out = []
    for i, e in enumerate(h or []):
        if e['phase'] in END: break
        s = t(e['at']); en = t(h[i + 1]['at']) if i + 1 < len(h) else t(end_at)
        cat = CAT.get(e['phase'], 'wait')
        if out and out[-1][0] == cat: out[-1] = (cat, out[-1][1], out[-1][2], en)
        else: out.append((cat, e['phase'], s, en))
    return out

def phase_bar(label, h, created, updated, phase, maxs=200, W=720):
    left = 0; usable = W - 70; tot = (t(updated) - t(created)).total_seconds(); x0 = t(created)
    o = [f'<svg viewBox="0 0 {W} 34" width="100%" role="img" aria-label="{esc(label)}">']
    for cat, ph, s, e in segments(h, updated):
        x = left + (s - x0).total_seconds() / maxs * usable; w = max(1.2, (e - s).total_seconds() / maxs * usable - 1)
        o.append(f'<rect x="{x:.1f}" y="2" width="{w:.1f}" height="18" rx="3" fill="{COLOR[cat]}"/>')
        if w > 26: o.append(f'<text x="{x + w / 2:.1f}" y="15" font-size="10" text-anchor="middle" fill="#fff">{(e - s).total_seconds():.0f}s</text>')
    lab, col, ic = END.get(phase, (phase, '#52514e', ''))
    o.append(f'<text x="{left + tot / maxs * usable + 6:.1f}" y="15" font-size="11"><tspan fill="{col}" font-weight="700">{ic}</tspan> {int(tot)}s {esc(lab.lower())}</text>')
    o.append(f'<text x="{left}" y="31" font-size="9.5" fill="#898781">{t(created):%d %b %H:%M:%S} UTC</text></svg>')
    return ''.join(o)

def legend():
    return '<div class="legend">' + ''.join(f'<span class="lg"><i style="background:{c}"></i>{esc(n)}</span>' for _, n, c in CATS) + \
           '<span>✓ deployed · ✕ stopped · ↷ superseded · ↺ rolled back</span></div>'

KIND = {'act': ('#ffffff', '#52514e'), 'ok': ('#e6f4e6', '#0ca30c'), 'fail': ('#fbe7e7', '#d03b3b'), 'keep': ('#f1f0ec', '#898781'), 'info': ('#eceaf9', '#6250d6')}
ICON = {'act': '▶', 'ok': '✓', 'fail': '✕', 'keep': '■', 'info': 'i'}
def wrap(text, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        if len(cur) + len(w) + 1 > width and cur: lines.append(cur); cur = w
        else: cur = (cur + ' ' + w).strip()
    return lines + [cur] if cur else lines
def flow(steps, W=720):
    n = len(steps); gap = 18; bw = (W - gap * (n - 1)) / n; H = 64
    o = [f'<svg viewBox="0 0 {W} {H}" width="100%" role="img" aria-label="Steps"><defs><marker id="a" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7 z" fill="#898781"/></marker></defs>']
    for i, (text, kind) in enumerate(steps):
        x = i * (bw + gap); fill, stroke = KIND[kind]
        o.append(f'<rect x="{x:.1f}" y="4" width="{bw:.1f}" height="{H - 8}" rx="8" fill="{fill}" stroke="{stroke}" stroke-width="1.5"/>')
        o.append(f'<text x="{x + 7:.1f}" y="17" font-size="10" fill="{stroke}" font-weight="700">{ICON[kind]}</text>')
        lines = wrap(text, max(8, int(bw / 6.2)))[:3]
        for j, l in enumerate(lines):
            o.append(f'<text x="{x + bw / 2:.1f}" y="{H / 2 + 4 - (len(lines) - 1) * 6.5 + j * 13:.1f}" font-size="10.5" text-anchor="middle" fill="#0b0b0b">{esc(l)}</text>')
        if i < n - 1: o.append(f'<path d="M{x + bw + 2:.1f} {H / 2} L{x + bw + gap - 3:.1f} {H / 2}" stroke="#898781" stroke-width="1.5" marker-end="url(#a)"/>')
    o.append('</svg>')
    return ''.join(o)

def img(name, cap):
    p = HERE / 'shots' / name; mime = 'image/png' if name.endswith('.png') else 'image/jpeg'
    return f'<figure><img src="data:{mime};base64,{base64.b64encode(p.read_bytes()).decode()}" alt="{esc(cap)}"/><figcaption>{esc(cap)}</figcaption></figure>'

# ---------- availability ----------
def probe(name):
    p = HERE / 'data' / name
    if name.endswith('.json'): return [(t(a), c) for a, c in json.load(open(p))]
    day = '2026-11-27'
    return [(t(day + 'T' + a + 'Z'), c) for a, c in (l.split() for l in p.read_text().splitlines() if l.strip())]
def availability(rows, start, end, title, bands=(), W=760):
    start, end = t(start), t(end); span = (end - start).total_seconds(); left, usable = 10, W - 20
    pts = [(x, c) for x, c in rows if start <= x <= end]
    o = [f'<svg viewBox="0 0 {W} 92" width="100%" role="img" aria-label="{esc(title)}">']
    for i, (a, b, lab) in enumerate(bands):
        a, b = max(t(a), start), min(t(b), end); x = left + (a - start).total_seconds() / span * usable; w = (b - a).total_seconds() / span * usable
        o.append(f'<rect x="{x:.1f}" y="14" width="{w:.1f}" height="36" fill="#eceaf9"/><text x="{x + 2:.1f}" y="{9 if i % 2 == 0 else 60}" font-size="8.5" fill="#6250d6">{esc(lab)}</text>')
    col = {'200': '#0ca30c', '503': '#eb6834', '000': '#d03b3b'}
    for x, c in pts:
        xx = left + (x - start).total_seconds() / span * usable; y = 38 if c == '200' else 28
        o.append(f'<rect x="{xx - 1.2:.1f}" y="{y - 8}" width="2.4" height="16" fill="{col.get(c, "#52514e")}"/>')
    o.append(f'<line x1="{left}" y1="56" x2="{left + usable}" y2="56" stroke="#c3c2b7"/>')
    for k in range(7):
        tm = datetime.fromtimestamp(start.timestamp() + span * k / 6, timezone.utc); x = left + usable * k / 6
        o.append(f'<text x="{x:.1f}" y="72" font-size="10" text-anchor="{"start" if k == 0 else "end" if k == 6 else "middle"}" fill="#898781">{tm:%H:%M:%S}</text>')
    o.append(f'<text x="{left}" y="88" font-size="10" fill="#52514e"><tspan fill="#0ca30c">■</tspan> 200 OK   <tspan fill="#eb6834">■</tspan> 503 maintenance page   <tspan fill="#d03b3b">■</tspan> no answer in 5 s   <tspan fill="#6250d6">■</tspan> change running</text></svg>')
    cnt = {}
    for _, c in pts: cnt[c] = cnt.get(c, 0) + 1
    return ''.join(o), cnt

# ---------- report ----------
CSS = """@page{size:A4;margin:15mm 13mm}body{font-family:'DejaVu Sans',sans-serif;color:#0b0b0b;font-size:10.3pt;line-height:1.42;margin:0;background:#fff}
h1{font-size:26pt;color:#8a1d5c;margin:0 0 6pt}h2{font-size:15pt;color:#8a1d5c;margin:16pt 0 6pt;border-bottom:1px solid #e1e0d9;padding-bottom:3pt}
h3{font-size:11.5pt;margin:0 0 3pt}p{margin:4pt 0}.sub{color:#52514e}.small{font-size:8.6pt;color:#52514e}.pb{break-before:page}
.kpis{display:flex;gap:8pt;margin:10pt 0}.kpi{flex:1;border:1px solid #e1e0d9;border-radius:8px;padding:8pt 10pt;background:#fcfcfb}.kpi b{display:block;font-size:17pt}.kpi span{color:#52514e;font-size:9pt}
table{border-collapse:collapse;width:100%;font-size:8.9pt;margin:6pt 0}th,td{border-bottom:1px solid #e1e0d9;padding:3pt 5pt;text-align:left;vertical-align:top}th{background:#f4f3ef}td.num{text-align:right;white-space:nowrap}
.card{border:1px solid #e1e0d9;border-radius:10px;padding:9pt 11pt;margin:9pt 0;break-inside:avoid}.meta{color:#52514e;font-size:9pt;margin-bottom:4pt}
.scenario{background:#fdf3f8;border-left:4px solid #8a1d5c;border-radius:6px;padding:6pt 9pt;margin:5pt 0 7pt}.scenario b{color:#8a1d5c}
.badge{display:inline-block;border-radius:10px;padding:0 7pt;font-size:8.5pt;font-weight:700;margin-left:4pt}.b-pass{background:#e6f4e6;color:#0a7d0a}.b-fix{background:#fdeee7;color:#a64500}.b-block{background:#f1f0ec;color:#52514e}
.pass{color:#0a7d0a;font-weight:700}.fix{color:#a64500;font-weight:700}.block{color:#52514e;font-weight:700}
.legend{display:flex;flex-wrap:wrap;gap:3pt 11pt;font-size:8.4pt;color:#52514e;margin:3pt 0}.lg i{display:inline-block;width:9pt;height:9pt;border-radius:2px;margin-right:4pt;vertical-align:-1pt}
figure{margin:6pt 0;break-inside:avoid}figure img{width:100%;border:1px solid #e1e0d9;border-radius:6px}figcaption{font-size:8.4pt;color:#52514e;margin-top:2pt}
.toc li{margin:2pt 0}ul{margin:3pt 0 3pt 14pt;padding:0}.gloss td:first-child{font-weight:700;white-space:nowrap;width:24%}"""

def badge(res):
    if res.startswith('Gap') or 'fixed' in res: return '<span class="badge b-fix">Gap found → fixed → pass</span>'
    if res.startswith('Blocked') or res.startswith('Not'): return f'<span class="badge b-block">{esc(res)}</span>'
    return f'<span class="badge b-pass">{esc(res)}</span>'
def cls(res): return 'fix' if ('fixed' in res or res.startswith('Gap')) else 'block' if res.startswith(('Blocked', 'Not')) else 'pass'

def card(x, part):
    o = [f'<div class="card"><h3>{esc(x["id"])}. {esc(x["title"])} {badge(x["result"])}</h3><div class="meta">{esc(x["where"])}</div>']
    o.append(f'<div class="scenario"><b>What we checked:</b> {esc(x["plain"])}</div>')
    o.append(flow(x['steps']))
    for spec in x.get('builds', []):
        b = build(*spec)
        if b: o.append(f'<p class="small"><b>{esc(b["branch"])} <code>{b["sha"][:7]}</code></b> · {esc((b["message"] or "").splitlines()[0][:230])}</p>' + phase_bar(b['sha'], b['history'], b['createdAt'], b['updatedAt'], b['phase']))
    if x.get('restore'):
        for op in IMPORT_LIST:
            if op['restored'] != x['restore']: continue
            if x['id'] == '5.7' and 'stg' not in op['environment']: continue
            if x['id'] == '5.4' and 'stg' in op['environment']: continue
            what = 'Code and data roll back' if op.get('rollback') else 'Restore'
            o.append(f'<p class="small"><b>{what} operation</b> · {esc(op["phase"])} · {esc((op["message"] or "")[:160])}</p>' +
                     phase_bar(op['id'], [{'phase': e['phase'], 'at': e['at']} for e in op['events']], op['createdAt'], op['updatedAt'], op['phase'], maxs=150))
    if x.get('seen'): o.append(f'<p class="small"><b>Result:</b> {esc(x["seen"])}</p>')
    for n, cap in x.get('shots', []): o.append(img(n, cap))
    o.append('</div>')
    return ''.join(o)

def all_tests(): return T.PART1 + T.PART2 + T.PART3 + T.PART4 + T.PART5

def main(out_pdf):
    tests = all_tests(); passed = sum(1 for x in tests if cls(x['result']) in ('pass', 'fix')); blocked = sum(1 for x in tests if cls(x['result']) == 'block')
    h = [f'<!doctype html><html><head><meta charset="utf-8"><title>OdooTec Projects Portal Tests</title><style>{CSS}</style></head><body>']
    h.append('<h1>OdooTec Projects Portal Tests</h1><p class="sub">End-to-end tests of the OdooTec projects portal, run through Claude in Chrome on the live HMLAB platform with the test projects <b>build-e2e-test</b> (Odoo 20) and <b>odoo10-test</b> (Odoo 10). 26 and 27 November 2026. Times are UTC (the portal shows local time, UTC+2). No customer project was touched.</p>')
    h.append(f'<div class="kpis"><div class="kpi"><b>{len(tests)}</b><span>tests, plus a first read-only run of {len(T.PART0)} screen groups</span></div><div class="kpi"><b>{passed}</b><span>passed (some after a fix)</span></div><div class="kpi"><b>{len(T.FINDINGS)}</b><span>problems found and fixed during testing</span></div><div class="kpi"><b>{blocked}</b><span>blocked</span></div></div>')
    h.append('<h2>Contents</h2><ol class="toc"><li>How to read this report</li><li>Part 0 · First read-only run (26 Nov morning)</li><li>Part 1 · Pushes, merges and roll backs (scenarios 1–20, 26 Nov)</li><li>Part 2 · Backups, restore, Staging mail, Shell and Odoo 10 (26 Nov evening)</li><li>Part 3 · More failure cases (27 Nov)</li><li>Part 4 · Interface quality (27 Nov)</li><li>Part 5 · Retest after the security fixes (28 Nov)</li><li>Production availability</li><li>Problems found and how they were fixed</li><li>Review notes and what is not covered</li></ol>')
    h.append('<h2>1. How to read this report</h2><p>Every test starts with a short box, <b>What we checked</b>, that explains the scenario in plain words. Then a row of step boxes shows what happened: ▶ an action by the tester, <span style="color:#0ca30c">✓</span> it worked, <span style="color:#d03b3b">✕</span> it was stopped or refused (the expected result for failure tests), ■ nothing changed. Where the test started a build, a bar shows how long each phase took, taken from the platform\'s own build records.</p>')
    h.append('<table class="gloss"><tr><th>Word</th><th>Meaning</th></tr>' + ''.join(f'<tr><td>{a}</td><td>{b}</td></tr>' for a, b in [
        ('Production (PRD)', 'The live Odoo site that customers use.'), ('Staging (STG-1, STG-2)', 'A safe test copy of Production with real-looking data; it cannot send real e-mails.'),
        ('Development', 'A branch for new work; only checked, not kept running.'), ('Push / merge', 'Sending code to a branch on GitHub / combining one branch into another from the portal.'),
        ('Build', 'What the platform does after a push: checks, then (if they pass) the release.'), ('Checks', 'Installing, upgrading and testing the code on a throwaway copy of the database first.'),
        ('Rolling update', 'Switching to new code without taking the site offline.'), ('Maintenance page', 'Shown for about a minute while a database upgrade or restore runs.'),
        ('Backup / snapshot', 'A copy of the database taken before every risky change, so it can be put back.'), ('Roll back', 'Returning to the previous code (and, with "Code and data", the previous database).')]) + '</table>')
    h.append('<h2 class="pb">Part 0 · First read-only run</h2><p>26 November, morning, on build-e2e-test: every screen and dialog was opened and cancelled; nothing was changed. These checks have no builds or screenshots of their own; their three findings were fixed the same day.</p>')
    h.append('<table><tr><th>Cases</th><th>Area</th><th>What we checked</th><th>Result</th></tr>' + ''.join(f'<tr><td>{esc(a)}</td><td>{esc(b)}</td><td>{esc(c)}</td><td class="{cls(d)}">{esc(d)}</td></tr>' for a, b, c, d in T.PART0) + '</table>')
    h.append('<h2 class="pb">2. Part 1 · Pushes, merges and roll backs</h2><p>Scenarios derived from the Odoo.sh workflow. Pushes were made in GitHub\'s web editor and merges and roll backs in the portal, all in Chrome; each result was checked on the cluster and Production was probed every 2 seconds while it changed.</p>' + legend())
    h += [card(x, 1) for x in T.PART1]
    h.append('<h2 class="pb">3. Part 2 · Backups, restore, Staging mail, Shell and Odoo 10</h2><p>The test-plan cases that need no second GitHub account, run on 26 November between 19:42 and 20:18 UTC.</p>')
    h += [card(x, 2) for x in T.PART2]
    h.append('<h2 class="pb">4. Part 3 · More failure cases</h2><p>Run on 27 November on Staging (STG-2) and, for 11.7, on Production. Each broken change was reverted straight after its result.</p>')
    h += [card(x, 3) for x in T.PART3]
    h.append('<h2 class="pb">5. Part 4 · Interface quality</h2><p>Read-only checks on 27 November in Chrome; the phone-width pictures come from the same interface build in demo mode at 390 px.</p>')
    h += [card(x, 4) for x in T.PART4]
    h.append('<h2 class="pb">6. Part 5 · Retest after the security fixes</h2><p>On 28 November the security audits changed the portal from release 319 to 333 and the interface from 139 to 141. The areas they touched were tested again in Chrome between 17:59 and 18:21 UTC.</p>')
    h += [card(x, 5) for x in T.PART5]
    # availability
    h.append('<h2 class="pb">7. Production availability</h2><p>While Production changed, a probe asked for its login page every 2 seconds. Green means the site answered; orange means the maintenance page was shown; red means no answer within 5 seconds.</p>')
    day1 = probe('probe-day1-prd.json')
    pb = [(build('PRD', s)['createdAt'], build('PRD', s)['updatedAt'], lab) for s, lab in [('2805b6c', 'S5'), ('f4bd62c', 'S6'), ('22bcd05', 'S7'), ('ea80958', 'S7 rerun'), ('51b366b', 'S8'), ('94fe6e5', 'S15')]]
    for title, rows, a, b, bands, note in [
        ('Morning run (scenarios 5–15)', day1, '2026-11-26T13:27:50Z', '2026-11-26T14:13:40Z', pb, 'Blank stretches are times when the probe was not running. Maintenance only during scenario 15\'s module upgrade. The two single timeouts (13:48:00, 14:11:34) happened outside any change; the next answer was 200 each time.'),
        ('Scenario 15: module upgrade on Production', probe('probe-s15.json'), '2026-11-26T14:07:40Z', '2026-11-26T14:11:00Z', [(build('PRD', '94fe6e5')['createdAt'], build('PRD', '94fe6e5')['updatedAt'], 'S15 build')], 'About 44 seconds of maintenance page.'),
        ('Scenario 20: update, then Code and data roll back', probe('probe-s20.json'), '2026-11-26T19:25:00Z', '2026-11-26T19:31:30Z', [(build('PRD', '50191c6')['createdAt'], build('PRD', '50191c6')['updatedAt'], 'Update'), ('2026-11-26T19:27:34Z', '2026-11-26T19:29:11Z', 'Roll back'), (build('PRD', 'd2c93d1')['createdAt'], build('PRD', 'd2c93d1')['updatedAt'], 'Rollback commit')], 'Two short maintenance windows: the update\'s upgrade and the restore.'),
        ('5.4: restore a backup on Production', probe('probe-b2-5.4.json'), '2026-11-26T19:44:00Z', '2026-11-26T19:46:30Z', [('2026-11-26T19:44:58Z', '2026-11-26T19:45:52Z', 'Restore')], 'About 51 seconds of maintenance page.'),
        ('11.7: upgrade failing on Production, rolled back', probe('probe-11.7.log'), '2026-11-27T19:44:20Z', '2026-11-27T19:46:30Z', [(build('PRD', '60a77ed')['createdAt'], build('PRD', '60a77ed')['updatedAt'], 'Upgrade + roll back')], 'About 50 seconds of maintenance page; nothing else.')]:
        svg, cnt = availability(rows, a, b, title, bands)
        h.append(f'<h3>{esc(title)}</h3>{svg}<p class="small">{cnt.get("200", 0)} answers 200, {cnt.get("503", 0)} maintenance answers{", " + str(cnt["000"]) + " timeouts" if cnt.get("000") else ""}. {esc(note)}</p>')
    # findings
    h.append('<h2 class="pb">8. Problems found and how they were fixed</h2><p>Every problem below was found by these tests, fixed in a pull request, deployed and checked again.</p><table><tr><th>Problem</th><th>Test</th><th>Fixed in</th></tr>' +
             ''.join(f'<tr><td>{esc(a)}</td><td>{esc(b)}</td><td>{esc(c)}</td></tr>' for a, b, c in T.FINDINGS) + '</table>')
    h.append('<h3>Still open or known limits</h3><table><tr><th>Item</th><th>Test</th><th>Status</th></tr>' + ''.join(f'<tr><td>{esc(a)}</td><td>{esc(b)}</td><td>{esc(c)}</td></tr>' for a, b, c in T.OPEN) + '</table>')
    # review + timings
    h.append('<h2 class="pb">9. Review notes and what is not covered</h2><p>This report was rebuilt from the platform\'s own records and compared with the three earlier PDFs (push and merge tests, section 11, sections 11 and 12). The earlier reports agreed with the records except for these small differences, corrected here:</p><ul>'
             '<li>Scenario 20\'s rollback commit build took 76 s (earlier: 77 s); 11.7\'s build took 91 s (earlier: 92 s): rounding.</li>'
             '<li>9.3: the build took 13 s including its queue; the earlier 10 s was the checks alone.</li>'
             '<li>The earlier push and merge report listed three PR #485 fixes as "pending deploy"; they were deployed (portal 308).</li><li>The earlier reports left out the first read-only run and its three fixes (PRs #479 and #481); they are Part 0 and in the findings here.</li></ul><p><b>Matched with the records:</b> all 45 tests here appear in the result tables of docs/testing/portal-browser-test-plan.md with the same results, and every fix listed was merged and deployed (PRs #479, #481, #483, #485, #504, #506, #508, #519, #523). Test-plan cases 3.4, 3.4a and 4.5 are covered by scenarios 6, 20 and 2/5.</p>'
             '<p>The availability charts of 26 November were recovered from the earlier PDF (the probe logs had been cleared); recovered times match the recorded maintenance windows within one second.</p>'
             '<p><b>Not covered:</b> roles with a second GitHub account (test plan section 8), typing passwords or sign-in codes (the owner signs in), real customer projects, load and performance, and server or database failures during an update.</p>')
    h.append('<h3>Every build in these tests</h3><table><tr><th>Started (UTC)</th><th>Project</th><th>Branch</th><th>Commit</th><th>What</th><th class="num">Time</th><th>Outcome</th></tr>' + ''.join(
        f'<tr><td>{t(b["createdAt"]):%d %b %H:%M:%S}</td><td>{esc(b["project"])}</td><td>{esc(b["branch"])}</td><td><code>{b["sha"][:7]}</code></td><td>{esc(b["commitMessage"][:70])}</td><td class="num">{int(total(b))} s</td><td>{esc(END.get(b["phase"], (b["phase"],))[0])}</td></tr>' for b in BUILDS) + '</table>')
    h.append('<p class="small">Generated by docs/guides/test-report/build_report.py from the build and restore records exported from the cluster, the availability probes and Claude in Chrome screenshots.</p></body></html>')
    html_path = Path(out_pdf).with_suffix('.html'); html_path.write_text(''.join(h))
    chrome = os.environ.get('CHROME') or shutil.which('chromium') or str(Path.home() / '.cache/ms-playwright/chromium_headless_shell-1155/chrome-linux/headless_shell')
    subprocess.run([chrome, '--no-sandbox', '--headless', '--no-pdf-header-footer', '--print-to-pdf=' + str(out_pdf), html_path.as_uri()], check=True, capture_output=True)
    print(out_pdf)

if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else str(HERE / 'OdooTec-Projects-Portal-Tests.pdf'))
