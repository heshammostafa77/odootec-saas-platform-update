// Synthetic sample data for the project detail prototype (English only).
export const dark = new URLSearchParams(location.search).get('theme') === 'dark';
export type Dot = 'ok' | 'fail' | 'run';
export const project = {name: 'example-enterprise', sub: 'example/enterprise · Odoo 20.0 Enterprise · OdooTec Cloud', address: 'example-enterprise.example.invalid', ends: '10 Dec 2026'};
export const summary = [['Production', 'Ready'], ['Staging', 'Building'], ['Odoo', '20.0 Enterprise'], ['Address', project.address], ['Subscription ends', project.ends]];
export const tabs = ['Branches', 'Builds', 'Status', 'Audit Logs', 'Settings'];
export const subTabs = ['History', 'Shell', 'Monitor', 'Logs', 'Backups', 'Settings'];
export const branches: {group: string; items: {name: string; ver: string; note: string; dot: Dot; active?: boolean}[]}[] = [
  {group: 'Production', items: [{name: 'PRD', ver: '20.0', note: 'Latest build failed; previous deployment is ready', dot: 'fail', active: true}]},
  {group: 'Staging', items: [{name: 'STG-example', ver: '20.0', note: 'Build checking', dot: 'run'}]},
  {group: 'Development', items: [{name: 'main', ver: '20.0', note: 'Latest build failed', dot: 'fail'}, {name: 'development/sidebar-example', ver: '20.0', note: 'Checks passed; no persistent deployment', dot: 'ok'}]},
];
export const commits = [
  {date: 'November 10, 2026', who: 'example-owner', bot: true, ago: '3 weeks ago', msg: 'Merge STG-example into PRD via HMLAB', sha: '00000000', build: 'No build', ok: undefined as boolean | undefined},
  {date: '', who: 'example-developer', bot: false, ago: '3 weeks ago', msg: '[FIX] Example invalid field', sha: '00000000', build: 'Build failed', ok: false},
  {date: '', who: 'example-developer', bot: false, ago: '3 weeks ago', msg: '[IMP] Example addon change 5', sha: '00000000', build: 'Build passed', ok: true},
];
