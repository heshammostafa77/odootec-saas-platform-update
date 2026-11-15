export async function projectDnsAvailable(settings, token, hostname) {
  if (!settings) return true;
  if (!token) throw new Error('The Cloudflare DNS token is unavailable.');
  const endpoint = 'https://api.cloudflare.com/client/v4/zones/' + settings.zoneId + '/dns_records';
  const response = await fetch(endpoint + '?' + new URLSearchParams({'name.exact':hostname}), {
    headers:{Authorization:'Bearer ' + token}, signal:AbortSignal.timeout(8000)
  });
  const data = await response.json();
  if (!response.ok || !data.success) throw new Error('Could not check hostname DNS.');
  return !data.result.some(record => record.name === hostname);
}

export async function ensureProjectDns(settings, token, hostname) {
  if (!settings) return;
  if (!token) throw new Error('The Cloudflare DNS token is unavailable.');
  const endpoint = 'https://api.cloudflare.com/client/v4/zones/' + settings.zoneId + '/dns_records';
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };

  const lookup = async () => {
    const query = new URLSearchParams({ 'name.exact': hostname, per_page: '100' });
    const response = await fetch(endpoint + '?' + query, { headers, signal: AbortSignal.timeout(8000) });
    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error('Cloudflare could not check the project DNS record (' + response.status + ').');
    }
    const records = data.result.filter(record => record.name === hostname);
    const addresses = records.filter(record => ['A', 'AAAA', 'CNAME'].includes(record.type));
    if (!addresses.length) return false;
    if (addresses.length === 1 && addresses[0].type === 'A' &&
        addresses[0].content === settings.address && addresses[0].proxied === false) return true;
    throw new Error('The project hostname already has conflicting DNS records. Review it in Cloudflare, then retry.');
  };

  if (await lookup()) return;
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST', headers, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ type: 'A', name: hostname, content: settings.address, ttl: 300, proxied: false })
    });
    const data = await response.json();
    if (response.ok && data.success) return;
  } catch {
    // The provider may have saved the record before the request timed out.
  }
  if (await lookup()) return;
  throw new Error('Cloudflare could not create the project DNS record. Retry from Create New.');
}

export async function deleteProjectDns(settings, token, hostname) {
  if (!settings) return;
  if (!token) throw new Error('The Cloudflare DNS token is unavailable.');
  const endpoint = 'https://api.cloudflare.com/client/v4/zones/' + settings.zoneId + '/dns_records';
  const headers = { Authorization: 'Bearer ' + token };
  const query = new URLSearchParams({ 'name.exact': hostname, type: 'A', content: settings.address });
  const response = await fetch(endpoint + '?' + query, { headers, signal: AbortSignal.timeout(8000) });
  const data = await response.json();
  if (!response.ok || !data.success) throw new Error('Could not check the project DNS record.');
  for (const record of data.result.filter(item => item.name === hostname &&
      item.type === 'A' && item.content === settings.address && item.proxied === false)) {
    const result = await fetch(endpoint + '/' + encodeURIComponent(record.id), {
      method: 'DELETE', headers, signal: AbortSignal.timeout(8000)
    });
    if (!result.ok && result.status !== 404) throw new Error('Could not delete the project DNS record. Retry Delete Project.');
  }
}
