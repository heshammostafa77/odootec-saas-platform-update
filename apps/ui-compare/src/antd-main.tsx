import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {Alert, Avatar, Badge, Button, Card, ConfigProvider, Input, Layout, Menu, Progress, Space, Statistic, Table, Tag, Typography, theme} from 'antd';
import enUS from 'antd/locale/en_US';
import arEG from 'antd/locale/ar_EG';
import {AppstoreOutlined, CloudOutlined, GithubOutlined, PlusOutlined, SearchOutlined, SettingOutlined, ThunderboltOutlined, WarningOutlined} from '@ant-design/icons';
import {cap, counts, dark, lang, rows, t, type Row, type State} from './data';

const L = t[lang];
document.documentElement.dir = L.dir;
document.documentElement.lang = lang;
const colour: Record<State, string> = {ready: 'success', building: 'processing', pending: 'warning', suspended: 'error', none: 'default'};
const brand = '#8a1a6a';

function StateTag({s}: {s: State}) {
  return <Badge status={colour[s] as 'success'} text={L.state[s]} />;
}

function App() {
  const {token} = theme.useToken();
  const columns = [
    {title: L.cols[0], key: 'p', render: (_: unknown, r: Row) => (
      <Space size={12}>
        <Avatar style={{background: brand}} size={40}>{r.name[0].toUpperCase()}</Avatar>
        <div>
          <Typography.Text strong>{r.name}</Typography.Text>{r.trial && <Tag style={{marginInlineStart: 8}}>{L.trial}</Tag>}
          <div><Typography.Text type="secondary" style={{fontSize: 12}}>{r.repo} · {r.odoo}</Typography.Text></div>
          {r.warn && <Alert style={{marginTop: 6}} type="warning" showIcon icon={<WarningOutlined />} message={L.warn} banner />}
        </div>
      </Space>)},
    {title: L.cols[1], key: 'prd', render: (_: unknown, r: Row) => <StateTag s={r.prd} />},
    {title: L.cols[2], key: 'stg', render: (_: unknown, r: Row) => <StateTag s={r.stg} />},
    {title: L.cols[3], key: 'n', responsive: ['md' as const], render: (_: unknown, r: Row) => <Typography.Text type="secondary">{r.note[lang]}</Typography.Text>},
    {title: L.cols[4], key: 'a', align: 'end' as const, render: () => <Space><Button icon={<GithubOutlined />}>{L.github}</Button><Button type="primary">{L.open}</Button></Space>},
  ];
  const stats = [counts.total, counts.ready, counts.building, counts.attention];
  const statColor = [undefined, token.colorSuccess, token.colorInfo, token.colorWarning];
  return (
    <Layout style={{minHeight: '100vh'}}>
      <Layout.Header style={{display: 'flex', alignItems: 'center', gap: 24, background: token.colorBgContainer, borderBottom: `1px solid ${token.colorBorderSecondary}`, paddingInline: 24}}>
        <Typography.Text strong style={{fontSize: 18, color: brand}}>odooTec <Typography.Text type="secondary" style={{fontSize: 11, letterSpacing: 2}}>{L.platform}</Typography.Text></Typography.Text>
        <Menu mode="horizontal" selectedKeys={['0']} style={{flex: 1, minWidth: 0, borderBottom: 0}}
          items={[<AppstoreOutlined />, <ThunderboltOutlined />, <CloudOutlined />, <SettingOutlined />].map((icon, i) => ({key: String(i), icon, label: L.nav[i]}))} />
        <Avatar style={{background: '#f5e0ef', color: brand}}>PU</Avatar>
      </Layout.Header>
      <Layout.Content style={{padding: '24px 24px 48px', maxWidth: 1240, width: '100%', margin: '0 auto'}}>
        <Alert type="info" showIcon message={L.sample} style={{marginBottom: 20}} />
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12, marginBottom: 20}}>
          <div>
            <Typography.Title level={2} style={{margin: 0}}>{L.title}</Typography.Title>
            <Typography.Text type="secondary">{L.sub}</Typography.Text>
          </div>
          <Space wrap>
            <Input prefix={<SearchOutlined />} placeholder={L.search} style={{width: 280}} allowClear />
            <Button type="primary" icon={<PlusOutlined />} style={{background: brand}}>{L.newProject}</Button>
          </Space>
        </div>
        <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 16, marginBottom: 20}}>
          {stats.map((v, i) => <Card key={i} size="small"><Statistic title={L.stats[i]} value={v} valueStyle={{color: statColor[i]}} /></Card>)}
        </div>
        <Card styles={{body: {padding: 0}}} style={{marginBottom: 20}}>
          <Table rowKey="name" dataSource={rows} columns={columns} pagination={false} scroll={{x: 'max-content'}} />
        </Card>
        <Card title={L.capacity} extra={<Typography.Text type="secondary">{L.capSub}</Typography.Text>}>
          <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 24}}>
            {([[L.mem, cap.mem], [L.cpu, cap.cpu], [L.disk, cap.disk]] as const).map(([l, v]) => (
              <div key={l}><Typography.Text type="secondary">{l}</Typography.Text><Progress percent={v} strokeColor={brand} /></div>))}
            <Statistic title={L.fit} value={cap.fit} suffix={<span style={{fontSize: 12}}>{L.fitSub}</span>} />
          </div>
        </Card>
        <Typography.Paragraph type="secondary" style={{marginTop: 16}}>{L.footer}</Typography.Paragraph>
      </Layout.Content>
    </Layout>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider direction={L.dir} locale={lang === 'ar' ? arEG : enUS}
      theme={{algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm, token: {colorPrimary: brand, borderRadius: 8, fontFamily: lang === 'ar' ? "'Noto Sans Arabic','Segoe UI',Tahoma,sans-serif" : "system-ui,'Segoe UI',sans-serif"}}}>
      <App />
    </ConfigProvider>
  </StrictMode>);
