import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {AlertTriangle, Cloud, Github, LayoutGrid, Plus, Search, Settings, Zap} from 'lucide-react';
import './shadcn.css';
import {cap, counts, dark, lang, rows, t, type State} from './data';
import {Alert, Avatar, Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Progress, Table, TD, TH} from './ui/primitives';
import {cn} from './lib';

const L = t[lang];
document.documentElement.dir = L.dir;
document.documentElement.lang = lang;
document.documentElement.classList.toggle('dark', dark);
const tone: Record<State, 'success' | 'info' | 'warning' | 'danger' | 'muted'> = {ready: 'success', building: 'info', pending: 'warning', suspended: 'danger', none: 'muted'};
const icons = [LayoutGrid, Zap, Cloud, Settings];

function App() {
  const stats = [counts.total, counts.ready, counts.building, counts.attention];
  const statTone = ['', 'text-emerald-600 dark:text-emerald-400', 'text-blue-600 dark:text-blue-400', 'text-amber-600 dark:text-amber-400'];
  return (
    <div className="min-h-screen">
      <header className="flex h-16 items-center gap-6 border-b bg-card px-6">
        <span className="text-lg font-semibold text-primary">odooTec <span className="ms-1 text-[11px] font-normal tracking-widest text-muted-foreground">{L.platform}</span></span>
        <nav className="hidden flex-1 gap-1 md:flex">
          {L.nav.map((n, i) => { const I = icons[i]; return (
            <a key={n} className={cn('inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm', i === 0 ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent')}><I className="size-4" />{n}</a>); })}
        </nav>
        <div className="flex-1 md:hidden" />
        <Avatar className="size-8 bg-accent text-sm text-primary">PU</Avatar>
      </header>
      <main className="mx-auto max-w-[1240px] space-y-5 px-6 pb-12 pt-6">
        <Alert className="bg-blue-50 text-blue-900 dark:bg-blue-950 dark:text-blue-200">{L.sample}</Alert>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h1 className="text-3xl font-semibold tracking-tight">{L.title}</h1><p className="text-sm text-muted-foreground">{L.sub}</p></div>
          <div className="flex flex-wrap gap-2">
            <div className="relative w-72"><Search className="pointer-events-none absolute start-3 top-2.5 size-4 text-muted-foreground" /><Input className="ps-9" placeholder={L.search} /></div>
            <Button><Plus className="size-4" />{L.newProject}</Button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {stats.map((v, i) => <Card key={i}><CardHeader className="p-4"><span className="text-sm text-muted-foreground">{L.stats[i]}</span><span className={cn('text-3xl font-semibold', statTone[i])}>{v}</span></CardHeader></Card>)}
        </div>
        <Card className="overflow-hidden">
          <Table>
            <thead className="bg-muted/60"><tr>{L.cols.map((c, i) => <TH key={i} className={i === 3 ? 'hidden md:table-cell' : ''}>{c}</TH>)}</tr></thead>
            <tbody className="[&>tr]:border-t">
              {rows.map(r => (
                <tr key={r.name} className="hover:bg-accent/40">
                  <TD><div className="flex items-start gap-3"><Avatar>{r.name[0].toUpperCase()}</Avatar>
                    <div className="min-w-0"><div className="flex items-center gap-2 font-medium">{r.name}{r.trial && <Badge tone="outline">{L.trial}</Badge>}</div>
                      <div className="text-xs text-muted-foreground">{r.repo} · {r.odoo}</div>
                      {r.warn && <Alert className="mt-2 border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"><AlertTriangle className="size-4 shrink-0" />{L.warn}</Alert>}</div></div></TD>
                  <TD><Badge tone={tone[r.prd]}><span className="size-1.5 rounded-full bg-current" />{L.state[r.prd]}</Badge></TD>
                  <TD><Badge tone={tone[r.stg]}><span className="size-1.5 rounded-full bg-current" />{L.state[r.stg]}</Badge></TD>
                  <TD className="hidden text-muted-foreground md:table-cell">{r.note[lang]}</TD>
                  <TD><div className="flex justify-end gap-2"><Button variant="outline"><Github className="size-4" />{L.github}</Button><Button>{L.open}</Button></div></TD>
                </tr>))}
            </tbody>
          </Table>
        </Card>
        <Card>
          <CardHeader><div className="flex flex-wrap items-baseline justify-between gap-2"><CardTitle>{L.capacity}</CardTitle><span className="text-sm text-muted-foreground">{L.capSub}</span></div></CardHeader>
          <CardContent className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {([[L.mem, cap.mem], [L.cpu, cap.cpu], [L.disk, cap.disk]] as const).map(([l, v]) => (
              <div key={l} className="space-y-2"><div className="flex justify-between text-sm"><span className="text-muted-foreground">{l}</span><span>{v}%</span></div><Progress value={v} /></div>))}
            <div><div className="text-sm text-muted-foreground">{L.fit}</div><div className="text-3xl font-semibold">{cap.fit} <span className="text-xs font-normal text-muted-foreground">{L.fitSub}</span></div></div>
          </CardContent>
        </Card>
        <p className="text-sm text-muted-foreground">{L.footer}</p>
      </main>
    </div>);
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
