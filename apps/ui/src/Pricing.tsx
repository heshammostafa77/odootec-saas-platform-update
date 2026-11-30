import {useEffect, useState} from 'react';
import {useRemote} from './useRemote';
import {readJson} from './create-project';
import {exampleMonth, money, parsePrices, parseVersions, unitLabel, validAmount, type PricedProduct, type PriceVersion} from './pricing';

// Settings → Pricing (owner only): OdooTec Projects resource prices, kept by OdooTec Billing
// (docs/BILLING.md). A change adds a dated price; prices already in force are never edited.
const endpoint = '/api/admin/pricing';
const dateTime = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'short'});
const when = (value: string) => dateTime.format(Date.parse(value));
const headers = {'Content-Type': 'application/json', 'X-HMLAB-Project': '1', Accept: 'application/json'};
type Change = {sar: string; usd: string; effectiveFrom?: string; note: string; confirmLargeChange: boolean};
type Refused = Error & {needsConfirmation?: boolean};

// The demo keeps prices in memory and applies the same 25% rule as the billing service.
let demoState: {products: PricedProduct[]; history: Record<string, PriceVersion[]>} | null = null;
async function demoData() {
  if (!import.meta.env.DEV) throw Error('Sample prices exist only in local development.');
  if (!demoState) {
    const products = (await import('./pricing-demo')).demoProducts();
    demoState = {products, history: Object.fromEntries(products.map(p => [p.code, p.current ? [p.current] : []]))};
  }
  return demoState;
}
async function demoSave(code: string, change: Change) {
  const state = await demoData(), product = state.products.find(p => p.code === code)!;
  const before = product.current!, big = (from: string, to: string) => Math.abs(Number(to) - Number(from)) / Number(from) > 0.25;
  if (!change.confirmLargeChange && (big(before.sar, change.sar) || big(before.usd, change.usd)))
    throw Object.assign(Error('This changes the price by more than 25%. Confirm to save it.'), {needsConfirmation: true});
  const version: PriceVersion = {id: crypto.randomUUID(), sar: Number(change.sar).toFixed(2), usd: Number(change.usd).toFixed(2),
    effectiveFrom: change.effectiveFrom || new Date().toISOString(), createdBy: 'github:owner', note: change.note || null};
  if (change.effectiveFrom) product.scheduled = [...product.scheduled, version]; else product.current = version;
  state.history[code] = [version, ...state.history[code]].sort((a, b) => Date.parse(b.effectiveFrom) - Date.parse(a.effectiveFrom));
}

async function save(code: string, change: Change, demo: boolean) {
  if (demo) return demoSave(code, change);
  const response = await fetch(endpoint + '/' + code + '/versions', {method: 'POST', credentials: 'same-origin', headers,
    signal: AbortSignal.timeout(15000), body: JSON.stringify(change)});
  if (response.status === 409) {
    const body = await response.json().catch(() => null) as {error?: string; needsConfirmation?: boolean} | null;
    throw Object.assign(Error(body?.error || 'This price was not saved.'), {needsConfirmation: body?.needsConfirmation === true});
  }
  await readJson(response);
}

function PriceForm({product, demo, onDone}: {product: PricedProduct; demo: boolean; onDone: (message: string) => void}) {
  const [sar, setSar] = useState(product.current?.sar ?? '');
  const [usd, setUsd] = useState(product.current?.usd ?? '');
  const [later, setLater] = useState(false);
  const [at, setAt] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState('');
  async function submit(confirmLargeChange: boolean) {
    if (!validAmount(sar) || !validAmount(usd)) { setError('Enter each price as an amount with at most two decimals.'); return; }
    if (later && !at) { setError('Choose when the new price starts.'); return; }
    setBusy(true); setError(''); setConfirm('');
    const effectiveFrom = later ? new Date(at).toISOString() : undefined;
    try {
      await save(product.code, {sar: sar.trim(), usd: usd.trim(), effectiveFrom, note: note.trim(), confirmLargeChange}, demo);
      onDone(effectiveFrom ? product.name + ': new price scheduled from ' + when(effectiveFrom) + '.' : product.name + ': new price saved. It applies from now.');
    } catch (failure) {
      const refused = failure as Refused;
      if (refused.needsConfirmation) setConfirm(refused.message); else setError(refused.message || 'This price was not saved.');
      setBusy(false);
    }
  }
  return <form className="pricing-form" onSubmit={event => { event.preventDefault(); void submit(false); }}>
    <div className="pricing-fields">
      <label>SAR {unitLabel[product.unit] || ''}<input inputMode="decimal" required value={sar} onChange={event => setSar(event.target.value)}/></label>
      <label>USD {unitLabel[product.unit] || ''}<input inputMode="decimal" required value={usd} onChange={event => setUsd(event.target.value)}/></label>
    </div>
    <fieldset className="pricing-start"><legend>Starts</legend>
      <label><input type="radio" name={'start-' + product.code} checked={!later} onChange={() => setLater(false)}/> Now</label>
      <label><input type="radio" name={'start-' + product.code} checked={later} onChange={() => setLater(true)}/> On</label>
      {later && <input type="datetime-local" aria-label="Start date and time" required value={at} onChange={event => setAt(event.target.value)}/>}
    </fieldset>
    <label>Note (optional)<input maxLength={500} value={note} onChange={event => setNote(event.target.value)}/></label>
    {error && <p className="status error" role="alert">{error}</p>}
    {confirm && <p className="pricing-confirm" role="alert">{confirm} <button type="button" className="secondary" disabled={busy} onClick={() => void submit(true)}>Save anyway</button></p>}
    <div className="pricing-actions"><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save new price'}</button>
      <button type="button" className="secondary" disabled={busy} onClick={() => onDone('')}>Cancel</button></div>
  </form>;
}

function History({code, demo}: {code: string; demo: boolean}) {
  const remote = useRemote(endpoint + '/' + code + '/versions', parseVersions, 0, false, '', !demo, 15000);
  const [local, setLocal] = useState<PriceVersion[] | null>(null);
  useEffect(() => { if (demo) void demoData().then(state => setLocal(state.history[code])); }, [demo, code]);
  const versions = demo ? local : remote.data;
  if (!demo && remote.error) return <p className="status error" role="alert">{remote.error}</p>;
  if (!versions) return <p role="status">Loading price history…</p>;
  return <div className="pricing-history" role="region" aria-label="Price history" tabIndex={0}><table>
    <thead><tr><th>Starts</th><th>SAR</th><th>USD</th><th>Changed by</th><th>Note</th></tr></thead>
    <tbody>{versions.map(v => <tr key={v.id}><td>{when(v.effectiveFrom)}</td><td>{money('SAR', v.sar)}</td><td>{money('USD', v.usd)}</td><td>{v.createdBy}</td><td>{v.note || ''}</td></tr>)}</tbody>
  </table></div>;
}

export function Pricing({demo}: {demo: boolean}) {
  const [revision, setRevision] = useState(0);
  const remote = useRemote(endpoint, parsePrices, 0, false, String(revision), !demo, 15000);
  const [local, setLocal] = useState<PricedProduct[] | null>(null);
  useEffect(() => { if (demo) void demoData().then(state => setLocal(state.products.map(p => ({...p})))); }, [demo, revision]);
  const products = demo ? local : remote.data;
  const [editing, setEditing] = useState('');
  const [history, setHistory] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function cancel(version: PriceVersion) {
    if (!window.confirm('Cancel the price scheduled from ' + when(version.effectiveFrom) + '?')) return;
    setError(''); setMessage('');
    try {
      if (demo) { const state = await demoData(); for (const p of state.products) p.scheduled = p.scheduled.filter(v => v.id !== version.id);
        for (const code of Object.keys(state.history)) state.history[code] = state.history[code].filter(v => v.id !== version.id); }
      else await readJson(await fetch(endpoint + '/versions/' + version.id, {method: 'DELETE', credentials: 'same-origin', headers, signal: AbortSignal.timeout(15000)}));
      setMessage('Scheduled price cancelled.'); setRevision(value => value + 1);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not cancel the price.'); }
  }
  const example = products && exampleMonth(products, 'sar');
  return <section className="sftp-admin" aria-labelledby="pricing-heading">
    <header className="sftp-admin-heading">
      <h1 id="pricing-heading">Pricing</h1>
      <p>OdooTec Projects resource prices in SAR and USD, before 15% VAT. Clients pay as they go for what their projects use each month. A change starts a new price on its date; earlier prices stay in the history. SaaS kit prices are set in Store Admin.</p>
    </header>
    {!demo && remote.loading && !products && <p role="status">Loading prices…</p>}
    {(error || !demo && remote.error && !products) && <p className="status error" role="alert">{error || remote.error}</p>}
    {message && <p className="sftp-admin-feedback" role="status">{message}</p>}
    {example && <p className="pricing-example">Example month: a Medium project with one staging environment and 20 GiB extra disk costs {money('SAR', example.total)} + {money('SAR', example.vat)} VAT.</p>}
    {products && <div className="sftp-admin-card pricing-card">{products.map(product =>
      <article className="pricing-row" key={product.code} aria-label={product.name}>
        <div className="pricing-summary">
          <span className="pricing-name"><strong>{product.name}</strong><small>{unitLabel[product.unit] || product.unit}</small></span>
          <span className="pricing-amount">{product.current ? <>{money('SAR', product.current.sar)}<small>{money('USD', product.current.usd)}</small></> : 'No price yet'}</span>
          <span className="pricing-meta">{product.current && <>Since {when(product.current.effectiveFrom)}<small>by {product.current.createdBy}</small></>}</span>
          {editing !== product.code && <button type="button" className="secondary" onClick={() => { setMessage(''); setEditing(product.code); }}>Change price</button>}
        </div>
        {product.scheduled.map(v => <p className="pricing-scheduled" key={v.id}>Scheduled from {when(v.effectiveFrom)}: {money('SAR', v.sar)} · {money('USD', v.usd)}{' '}
          <button type="button" className="link" onClick={() => void cancel(v)}>Cancel this change</button></p>)}
        {editing === product.code && <PriceForm product={product} demo={demo} onDone={text => { setEditing(''); if (text) { setMessage(text); setRevision(value => value + 1); } }}/>}
        <button type="button" className="link" aria-expanded={history === product.code} onClick={() => setHistory(history === product.code ? '' : product.code)}>
          {history === product.code ? 'Hide price history' : 'Show price history'}</button>
        {history === product.code && <History key={product.code + revision} code={product.code} demo={demo}/>}
      </article>)}</div>}
  </section>;
}
