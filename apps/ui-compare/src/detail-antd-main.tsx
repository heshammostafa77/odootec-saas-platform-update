import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {Avatar, Badge, Button, ConfigProvider, Dropdown, Input, Layout, Menu, Space, Tabs, Tag, Timeline, Typography, Card, Pagination, Breadcrumb, Segmented, theme} from 'antd';
import {AppstoreOutlined, CloudOutlined, GithubOutlined, SettingOutlined, ThunderboltOutlined, CopyOutlined, BranchesOutlined, DeleteOutlined, DownOutlined, ForkOutlined, MergeOutlined} from '@ant-design/icons';
import {branches, commits, dark, project, subTabs, summary, tabs, type Dot} from './detail-data';

const brand = '#8a1a6a';
const st: Record<Dot, 'success' | 'error' | 'processing'> = {ok: 'success', fail: 'error', run: 'processing'};

function App() {
  const {token} = theme.useToken();
  return (
    <Layout style={{minHeight: '100vh'}}>
      <Layout.Header style={{display: 'flex', alignItems: 'center', gap: 24, background: token.colorBgContainer, borderBottom: `1px solid ${token.colorBorderSecondary}`, paddingInline: 24}}>
        <Typography.Text strong style={{fontSize: 18, color: brand}}>odooTec <Typography.Text type="secondary" style={{fontSize: 11, letterSpacing: 2}}>PLATFORM</Typography.Text></Typography.Text>
        <Menu mode="horizontal" selectedKeys={['0']} style={{flex: 1, minWidth: 0, borderBottom: 0}}
          items={[[<AppstoreOutlined />, 'Projects'], [<ThunderboltOutlined />, 'Infrastructure'], [<CloudOutlined />, 'Platform setup'], [<SettingOutlined />, 'Settings']].map(([icon, label], i) => ({key: String(i), icon, label}))} />
        <Avatar style={{background: '#f5e0ef', color: brand}}>PU</Avatar>
      </Layout.Header>
      <Layout.Content style={{padding: '20px 24px 48px', maxWidth: 1320, width: '100%', margin: '0 auto'}}>
        <Card style={{marginBottom: 20}}>
          <Breadcrumb items={[{title: 'Projects'}, {title: project.name}]} style={{marginBottom: 12}} />
          <div style={{display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap'}}>
            <Space size={16}>
              <Avatar size={56} shape="square" style={{background: '#e3f1ee', color: '#0f6b5c', fontSize: 24}}>E</Avatar>
              <div><Typography.Title level={3} style={{margin: 0}}>{project.name}</Typography.Title><Typography.Text type="secondary">{project.sub}</Typography.Text></div>
            </Space>
            <Button icon={<GithubOutlined />}>GitHub</Button>
          </div>
          <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 12, margin: '20px 0 8px'}}>
            {summary.map(([k, v]) => (
              <Card key={k} size="small" style={{background: token.colorFillQuaternary}}>
                <Typography.Text type="secondary" style={{fontSize: 11, letterSpacing: 1, textTransform: 'uppercase'}}>{k}</Typography.Text>
                <div>{k === 'Production' ? <Badge status="success" text={v} /> : k === 'Staging' ? <Badge status="processing" text={v} /> : k === 'Address' ? <Typography.Text code copyable={{icon: <CopyOutlined />}} ellipsis>{v}</Typography.Text> : <Typography.Text strong>{v}</Typography.Text>}</div>
              </Card>))}
          </div>
          <Tabs activeKey="Branches" items={tabs.map(t => ({key: t, label: t}))} />
        </Card>
        <div style={{display: 'grid', gridTemplateColumns: 'minmax(260px,340px) 1fr', gap: 20, alignItems: 'start'}} className="split">
          <Card title="Branches" size="small">
            <Input.Search placeholder="Filter branches..." style={{marginBottom: 12}} />
            {branches.map(g => (
              <div key={g.group} style={{marginBottom: 12}}>
                <Typography.Text type="secondary" style={{fontSize: 11, letterSpacing: 1, textTransform: 'uppercase'}}>{g.group}</Typography.Text>
                {g.items.map(b => (
                  <div key={b.name} style={{padding: '8px 12px', marginTop: 6, borderRadius: 8, border: `1px solid ${b.active ? brand : token.colorBorderSecondary}`, background: b.active ? token.colorFillQuaternary : undefined}}>
                    <div style={{display: 'flex', justifyContent: 'space-between'}}><Typography.Text strong><BranchesOutlined /> {b.name}</Typography.Text><span><Typography.Text type="secondary">{b.ver}</Typography.Text> <Badge status={st[b.dot]} /></span></div>
                    <Typography.Text type="secondary" style={{fontSize: 12}}>{b.note}</Typography.Text>
                  </div>))}
              </div>))}
          </Card>
          <Card>
            <Typography.Text type="secondary" style={{fontSize: 11, letterSpacing: 1}}>PRODUCTION</Typography.Text>
            <div style={{display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap'}}>
              <Typography.Title level={2} style={{margin: 0}}>PRD</Typography.Title><Tag color="error">Latest build failed; previous deployment is ready</Tag>
            </div>
            <Space wrap style={{margin: '12px 0'}}>
              <Dropdown.Button type="primary" menu={{items: [{key: '1', label: 'Connect as...'}]}} icon={<DownOutlined />}>Connect</Dropdown.Button>
              <Button icon={<GithubOutlined />}>GitHub</Button><Button icon={<CopyOutlined />}>Clone</Button><Button icon={<ForkOutlined />}>Fork</Button>
              <Button icon={<MergeOutlined />} disabled>Merge</Button><Button icon={<DeleteOutlined />} disabled>Delete</Button>
            </Space>
            <Tabs activeKey="History" items={subTabs.map(t => ({key: t, label: t}))} />
            <Timeline style={{marginTop: 16}} items={commits.map(c => ({
              color: c.ok === undefined ? 'gray' : c.ok ? 'green' : 'red',
              children: (
                <div>
                  {c.date && <Typography.Title level={5} style={{marginTop: 0}}>{c.date}</Typography.Title>}
                  <Card size="small">
                    <div style={{display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap'}}>
                      <Space><Avatar size="small">{c.who[8].toUpperCase()}</Avatar><Typography.Text strong>{c.who}</Typography.Text>{c.bot && <Tag>bot</Tag>}<Typography.Text type="secondary">{c.ago}</Typography.Text></Space>
                      <Tag color={c.ok === undefined ? 'default' : c.ok ? 'success' : 'error'}>{c.build}</Tag>
                    </div>
                    <div style={{display: 'flex', justifyContent: 'space-between', marginTop: 8}}><span>{c.msg}</span><Typography.Text code>{c.sha}</Typography.Text></div>
                  </Card>
                </div>)}))} />
            <div style={{textAlign: 'center'}}><Pagination simple defaultCurrent={1} total={30} /></div>
          </Card>
        </div>
        <style>{`@media(max-width:820px){.split{grid-template-columns:1fr!important}}`}</style>
      </Layout.Content>
    </Layout>);
}
createRoot(document.getElementById('root')!).render(
  <StrictMode><ConfigProvider theme={{algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm, token: {colorPrimary: brand, borderRadius: 8}}}><App /></ConfigProvider></StrictMode>);
