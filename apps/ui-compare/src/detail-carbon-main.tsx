import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {Breadcrumb, BreadcrumbItem, Button, Header, HeaderName, HeaderNavigation, HeaderMenuItem, Layer, OverflowMenu, OverflowMenuItem, Pagination, Search, Tab, TabList, Tabs, Tag, Theme, Tile} from '@carbon/react';
import {LogoGithub, Copy, Fork, Branch, Merge, TrashCan} from '@carbon/icons-react';
import './carbon.scss';
import {branches, commits, dark, project, subTabs, summary, tabs, type Dot} from './detail-data';

const dotColor: Record<Dot, string> = {ok: '#24a148', fail: '#da1e28', run: '#0f62fe'};
document.body.style.background = dark ? '#161616' : '#f4f4f4';

function App() {
  return (
    <Theme theme={dark ? 'g100' : 'g10'} style={{minHeight: '100vh'}}>
      <Header aria-label="OdooTec platform">
        <HeaderName href="#" prefix="odooTec">PLATFORM</HeaderName>
        <HeaderNavigation aria-label="Main">
          <HeaderMenuItem href="#" isCurrentPage>Projects</HeaderMenuItem><HeaderMenuItem href="#">Infrastructure</HeaderMenuItem>
          <HeaderMenuItem href="#">Platform setup</HeaderMenuItem><HeaderMenuItem href="#">Settings</HeaderMenuItem>
        </HeaderNavigation>
      </Header>
      <div className="wrap" style={{paddingTop: '4rem'}}>
        <Tile className="hdr">
          <Breadcrumb noTrailingSlash><BreadcrumbItem href="#">Projects</BreadcrumbItem><BreadcrumbItem isCurrentPage>{project.name}</BreadcrumbItem></Breadcrumb>
          <div className="top" style={{marginTop: '.75rem'}}>
            <div className="who"><div className="logo">E</div><div><h2>{project.name}</h2><span className="dim">{project.sub}</span></div></div>
            <Button kind="tertiary" renderIcon={LogoGithub}>GitHub</Button>
          </div>
          <div className="tiles">
            {summary.map(([k, v]) => (
              <div key={k}><div className="eyebrow">{k}</div>
                <div style={{display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'}}>
                  {k === 'Production' && <span className="dot" style={{background: dotColor.ok, margin: 0}} />}{k === 'Staging' && <span className="dot" style={{background: dotColor.run, margin: 0}} />}
                  {k === 'Address' ? <code>{v}</code> : v}{k === 'Address' && <Copy size={16} />}
                </div></div>))}
          </div>
          <Tabs><TabList aria-label="Project sections">{tabs.map(t => <Tab key={t}>{t}</Tab>)}</TabList></Tabs>
        </Tile>
        <div className="split">
          <Tile>
            <Search size="md" labelText="Filter" placeholder="Filter branches..." />
            {branches.map(g => (
              <div key={g.group} style={{marginTop: '1rem'}}><div className="eyebrow">{g.group}</div>
                {g.items.map(b => (
                  <div key={b.name} className={'br' + (b.active ? ' active' : '')}>
                    <div className="row"><strong><Branch size={14} /> {b.name}</strong><span className="dim">{b.ver}<span className="dot" style={{background: dotColor[b.dot]}} /></span></div>
                    <span className="dim" style={{fontSize: '.75rem'}}>{b.note}</span>
                  </div>))}
              </div>))}
          </Tile>
          <Tile>
            <div className="eyebrow">Production</div>
            <div className="row" style={{justifyContent: 'flex-start', gap: '1rem'}}><h1>PRD</h1><Tag type="red">Latest build failed; previous deployment is ready</Tag></div>
            <div className="actions">
              <Button>Connect</Button><OverflowMenu aria-label="Connect options" flipped><OverflowMenuItem itemText="Connect as..." /></OverflowMenu>
              <Button kind="tertiary" renderIcon={LogoGithub}>GitHub</Button><Button kind="tertiary" renderIcon={Copy}>Clone</Button><Button kind="tertiary" renderIcon={Fork}>Fork</Button>
              <Button kind="tertiary" renderIcon={Merge} disabled>Merge</Button><Button kind="danger--tertiary" renderIcon={TrashCan} disabled>Delete</Button>
            </div>
            <Tabs><TabList aria-label="Branch sections" contained>{subTabs.map(t => <Tab key={t}>{t}</Tab>)}</TabList></Tabs>
            <div style={{marginTop: '1.5rem'}}>
              {commits.map((c, i) => (
                <div key={i}>
                  {c.date && <h4 style={{marginBottom: '.75rem'}}>{c.date}</h4>}
                  <div className="commit" style={{['--c' as string]: c.ok === undefined ? '#8d8d8d' : c.ok ? '#24a148' : '#da1e28'}}>
                    <div className="row"><span><strong>{c.who}</strong> {c.bot && <Tag size="sm" type="gray">bot</Tag>} <span className="dim">{c.ago}</span></span>
                      <Tag size="sm" type={c.ok === undefined ? 'gray' : c.ok ? 'green' : 'red'}>{c.build}</Tag></div>
                    <div className="msg"><span>{c.msg}</span><code className="dim">{c.sha}</code></div>
                  </div>
                </div>))}
            </div>
            <Pagination page={1} pageSize={10} pageSizes={[10, 20]} totalItems={30} />
          </Tile>
        </div>
      </div>
    </Theme>);
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
