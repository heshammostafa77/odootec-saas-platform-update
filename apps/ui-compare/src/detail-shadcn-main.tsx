import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {ChevronDown, Cloud, Copy, GitBranch, GitFork, GitMerge, Github, LayoutGrid, Search, Settings, Trash2, Zap} from 'lucide-react';
import './shadcn.css';
import {branches, commits, dark, project, subTabs, summary, tabs, type Dot} from './detail-data';
import {Avatar, Badge, Button, Card, Input} from './ui/primitives';
import {cn} from './lib';

document.documentElement.classList.toggle('dark', dark);
const dotCls: Record<Dot, string> = {ok: 'bg-emerald-500', fail: 'bg-red-500', run: 'bg-blue-500 animate-pulse'};
const icons = [LayoutGrid, Zap, Cloud, Settings];
const Eyebrow = ({children}: {children: string}) => <div className="text-[11px] font-medium uppercase tracking-widest text-muted-foreground">{children}</div>;
const TabRow = ({items, active, className}: {items: string[]; active: string; className?: string}) => (
  <div className={cn('flex gap-1 overflow-x-auto border-b', className)}>
    {items.map(t => <a key={t} className={cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm', t === active ? 'border-primary font-medium text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>{t}</a>)}
  </div>);

function App() {
  return (
    <div className="min-h-screen">
      <header className="flex h-16 items-center gap-6 border-b bg-card px-6">
        <span className="text-lg font-semibold text-primary">odooTec <span className="ms-1 text-[11px] font-normal tracking-widest text-muted-foreground">PLATFORM</span></span>
        <nav className="hidden flex-1 gap-1 md:flex">
          {['Projects', 'Infrastructure', 'Platform setup', 'Settings'].map((n, i) => { const I = icons[i]; return (
            <a key={n} className={cn('inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm', i === 0 ? 'bg-accent font-medium text-primary' : 'text-muted-foreground hover:bg-accent')}><I className="size-4" />{n}</a>); })}
        </nav>
        <div className="flex-1 md:hidden" /><Avatar className="size-8 bg-accent text-sm text-primary">PU</Avatar>
      </header>
      <main className="mx-auto max-w-[1320px] space-y-5 px-6 pb-12 pt-5">
        <Card className="p-5">
          <div className="mb-3 text-xs text-muted-foreground">‹ Projects</div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <Avatar className="size-14 rounded-xl bg-emerald-100 text-2xl text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">E</Avatar>
              <div><h1 className="text-2xl font-semibold tracking-tight">{project.name}</h1><p className="text-sm text-muted-foreground">{project.sub}</p></div>
            </div>
            <Button variant="outline"><Github className="size-4" />GitHub</Button>
          </div>
          <div className="my-5 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
            {summary.map(([k, v]) => (
              <div key={k} className="min-w-0 rounded-lg bg-muted/60 px-3 py-2">
                <Eyebrow>{k}</Eyebrow>
                <div className="mt-0.5 flex items-center gap-1.5 truncate text-sm font-medium">
                  {k === 'Production' && <span className="size-2 rounded-full bg-emerald-500" />}{k === 'Staging' && <span className="size-2 animate-pulse rounded-full bg-blue-500" />}
                  {k === 'Address' ? <code className="truncate text-xs">{v}</code> : v}{k === 'Address' && <Copy className="size-3.5 shrink-0 text-muted-foreground" />}
                </div>
              </div>))}
          </div>
          <TabRow items={tabs} active="Branches" />
        </Card>
        <div className="grid items-start gap-5 lg:grid-cols-[340px_1fr]">
          <Card className="p-4">
            <div className="relative mb-4"><Search className="pointer-events-none absolute start-3 top-2.5 size-4 text-muted-foreground" /><Input className="ps-9" placeholder="Filter branches..." /></div>
            {branches.map(g => (
              <div key={g.group} className="mb-4"><Eyebrow>{g.group}</Eyebrow>
                <div className="mt-2 space-y-2">
                  {g.items.map(b => (
                    <div key={b.name} className={cn('rounded-lg border px-3 py-2', b.active && 'border-primary bg-accent')}>
                      <div className="flex items-center justify-between"><span className="flex items-center gap-1.5 text-sm font-medium"><GitBranch className="size-3.5 text-muted-foreground" />{b.name}</span><span className="flex items-center gap-2 text-xs text-muted-foreground">{b.ver}<span className={cn('size-2 rounded-full', dotCls[b.dot])} /></span></div>
                      <div className="text-xs text-muted-foreground">{b.note}</div>
                    </div>))}
                </div></div>))}
          </Card>
          <Card className="p-5">
            <Eyebrow>Production</Eyebrow>
            <div className="mt-1 flex flex-wrap items-center gap-3"><h2 className="text-3xl font-semibold">PRD</h2><Badge tone="danger">Latest build failed; previous deployment is ready</Badge></div>
            <div className="my-4 flex flex-wrap gap-2">
              <div className="flex"><Button className="rounded-e-none">Connect</Button><Button className="rounded-s-none border-s border-primary-foreground/30 px-2" size="icon"><ChevronDown className="size-4" /></Button></div>
              <Button variant="outline"><Github className="size-4" />GitHub</Button><Button variant="outline"><Copy className="size-4" />Clone</Button><Button variant="outline"><GitFork className="size-4" />Fork</Button>
              <Button variant="outline" disabled><GitMerge className="size-4" />Merge</Button><Button variant="outline" disabled><Trash2 className="size-4" />Delete</Button>
            </div>
            <TabRow items={subTabs} active="History" />
            <div className="mt-6 space-y-4 border-s ps-6">
              {commits.map((c, i) => (
                <div key={i} className="relative">
                  <span className={cn('absolute -start-[31px] top-5 size-2.5 rounded-full ring-4 ring-card', c.ok === undefined ? 'bg-muted-foreground' : c.ok ? 'bg-emerald-500' : 'bg-red-500')} />
                  {c.date && <h3 className="mb-2 font-semibold">{c.date}</h3>}
                  <div className="rounded-lg border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm"><Avatar className="size-6 text-xs">{c.who[8].toUpperCase()}</Avatar><b>{c.who}</b>{c.bot && <Badge tone="outline">bot</Badge>}<span className="text-muted-foreground">{c.ago}</span></div>
                      <Badge tone={c.ok === undefined ? 'muted' : c.ok ? 'success' : 'danger'}>{c.build}</Badge>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-md bg-muted/60 px-3 py-1.5 text-sm"><span>{c.msg}</span><code className="text-xs text-muted-foreground">{c.sha}</code></div>
                  </div>
                </div>))}
            </div>
            <div className="mt-5 flex justify-center gap-2"><Button variant="outline" disabled>Previous</Button><Button variant="outline" className="border-primary bg-accent text-primary">Page 1</Button><Button variant="outline">Next</Button></div>
          </Card>
        </div>
      </main>
    </div>);
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
