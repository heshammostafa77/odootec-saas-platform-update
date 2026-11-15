import { randomBytes, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';

const [helm = 'helm'] = process.argv.slice(2);
const owner = 'heshammostafa77';
const origin = 'https://portal.cloud.odootec.com';
const local = 'http://127.0.0.1:18741';
const nonce = randomBytes(32).toString('hex');
const manifest = {
  name: 'HMLAB Odoo Pilot ' + owner,
  url: origin,
  hook_attributes: { url: origin + '/github/webhook', active: true },
  redirect_url: local + '/registered',
  callback_urls: [origin + '/github/callback'],
  public: false,
  default_events: ['push'],
  default_permissions: { contents: 'read', repository_creation: 'write' }
};
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const kubeconfig = process.env.KUBECONFIG;
if (!kubeconfig) throw new Error('Set KUBECONFIG to the HMLAB kubeconfig.');
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = app => {
  const now = Math.floor(Date.now() / 1000);
  const body = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({ iat: now - 30, exp: now + 540, iss: app.id });
  return body + '.' + sign('RSA-SHA256', Buffer.from(body), app.pem).toString('base64url');
};
async function github(path, options) {
  const result = await fetch('https://api.github.com' + path, { ...options, signal: AbortSignal.timeout(12000) });
  if (!result.ok) throw new Error('GitHub returned HTTP ' + result.status);
  return result.json();
}

let app;
let installed = false;
const server = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  const url = new URL(req.url, local);
  if (req.headers.host !== '127.0.0.1:18741') {
    res.writeHead(400).end('Unexpected host.');
    return;
  }
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      res.end('<h1>Register the private HMLAB GitHub App</h1><p>Sign in as ' + owner +
        '. Review the app permissions on GitHub.</p><form method="post" action="https://github.com/settings/apps/new?state=' +
        nonce + '"><input type="hidden" name="manifest" value="' + escape(JSON.stringify(manifest)) +
        '"><button>Open GitHub registration</button></form>');
    } else if (req.method === 'GET' && url.pathname === '/registered') {
      const code = url.searchParams.get('code');
      if (url.searchParams.get('state') !== nonce || !/^[a-zA-Z0-9_-]+$/.test(code ?? '')) {
        res.writeHead(400).end('Registration state did not match. Return to the local start page.');
        return;
      }
      if (!app) app = await github('/app-manifests/' + code + '/conversions', { method: 'POST' });
      if (app.owner?.login.toLowerCase() !== owner || app.owner?.type !== 'User') {
        throw new Error('The app was registered under a different GitHub account.');
      }
      const secret = {
        apiVersion: 'v1', kind: 'Secret',
        metadata: { name: 'platform-github-app', namespace: 'hmlab-platform' },
        stringData: {
          'app-id': String(app.id), 'client-id': app.client_id, 'client-secret': app.client_secret,
          'private-key': app.pem, 'webhook-secret': app.webhook_secret
        }
      };
      if (Object.values(secret.stringData).some(value => !value)) throw new Error('GitHub omitted an app credential.');
      execFileSync('kubectl', ['apply', '--server-side', '-f', '-'], {
        input: JSON.stringify(secret), stdio: ['pipe', 'ignore', 'ignore']
      });
      res.writeHead(303, { Location: '/install' }).end();
    } else if (req.method === 'GET' && url.pathname === '/install' && app) {
      res.end('<h1>Install the HMLAB GitHub App</h1><p>Choose Only select repositories and limit it to disposable pilot repositories. Then return to this tab.</p>' +
        '<p><a target="_blank" rel="noopener noreferrer" href="https://github.com/apps/' + escape(app.slug) +
        '/installations/new">Open GitHub installation</a></p><form method="post" action="/connect?state=' + nonce +
        '"><button>Connect installation to HMLAB</button></form>');
    } else if (req.method === 'POST' && url.pathname === '/connect' && app && url.searchParams.get('state') === nonce) {
      const installations = await github('/app/installations', { headers: { Authorization: 'Bearer ' + token(app) } });
      const installation = installations.find(item => item.account.login.toLowerCase() === owner && item.repository_selection === 'selected' && !item.suspended_at);
      if (!installation) throw new Error('Install the app on your personal account with Only select repositories first.');
      const result = spawnSync(helm, ['upgrade', '--install', 'platform-setup', './chart', '-n', 'hmlab-platform',
        '-f', 'environments/hmlab/values-hmlab.yaml', '-f', 'environments/hmlab/values-hmlab-github.yaml', '--set-string',
        'github.installationId=' + installation.id, '--wait', '--timeout', '90s'], { encoding: 'utf8', timeout: 100000 });
      if (result.status !== 0) throw new Error('The HMLAB portal upgrade failed.');
      installed = true;
      console.log('Connected personal GitHub installation ' + installation.id + ' to HMLAB.');
      res.end('<h1>GitHub connected</h1><a href="' + origin + '/projects">Open HMLAB Projects and sign in</a>');
    } else res.writeHead(404).end('Page unavailable.');
  } catch (error) {
    res.writeHead(400).end('<p>' + escape(error.message.split('\n')[0]) + '</p><p><a href="/install">Return to installation</a></p>');
  }
});
server.listen(18741, '127.0.0.1', () => console.log('Open ' + local + ' in the browser signed in to GitHub.'));
setTimeout(() => {
  if (!installed) console.log('GitHub registration helper expired.');
  server.close();
}, 30 * 60 * 1000).unref();
