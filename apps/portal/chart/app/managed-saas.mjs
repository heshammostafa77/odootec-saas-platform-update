import { createHash, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { smallJson } from './import-sftp.mjs';
import { bootstrapModule, demoTemplateId, githubRepository } from './saas-packages.mjs';

const exec = promisify(execFile);
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const orderId = new RegExp('^' + uuid + '$');
const instancePath = new RegExp('^/api/internal/managed-saas/(managed-(' + uuid + '))(/details|/access|/password|/lifecycle|/retirement|/restore|/backups|/logs|/usage|/updates|/sizing|/users|/remove|/steps|/retry|/database)?$');
const digest = value => createHash('sha256').update(value).digest();
export const managedProjectSlug = id => 'saas-' + id.replaceAll('-', '').slice(0, 25);

export function managedRelease(releases, template) {
  if (!new RegExp('^project:' + uuid + '$').test(template ?? '') || !Object.hasOwn(releases, template.slice(8))) return null;
  const release = releases[template.slice(8)];
  if (!release || !['construction','property','fund'].includes(release.package) || !/^[a-z0-9][\w.-]*\/[a-z0-9][\w.-]*$/i.test(release.repository || '') ||
      !/^[a-f0-9]{40}$/.test(release.revision || '') || !/^[a-f0-9]{64}$/.test(release.seedSha256 || '') ||
      !Array.isArray(release.seedSecrets) || !release.seedSecrets.length || release.seedSecrets.length > 128 ||
      new Set(release.seedSecrets).size !== release.seedSecrets.length ||
      !release.seedSecrets.every(name => typeof name === 'string' && /^saas-seed-[a-z0-9-]{1,60}$/.test(name)) ||
      !/^[a-z0-9-]+$/.test(release.odooRelease || '') || !/@sha256:[a-f0-9]{64}$/.test(release.image || '')) return null;
  return release;
}

export const validSaasSubdomain = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(value)
  && !/^(?:saas-|xn--)/.test(value);

export const managedOrderFingerprint = order => digest(JSON.stringify([
  order.template, order.company, order.customerEmail, order.term, order.seats,
  ...(order.odooSubdomain ? [order.odooSubdomain] : []),
  ...(order.restore ? [order.restore.sourceId, order.restore.backupId] : [])
])).toString('hex');

function releaseReference(template, release) {
  if (release.bootstrapModule) {
    const { repository, repositoryId, revision, odooRelease, image } = release;
    return template + '@' + digest(JSON.stringify([repository, repositoryId, revision, odooRelease, image, release.bootstrapModule])).toString('hex');
  }
  const {package: name, repository, revision, seedSha256, seedSecrets, odooRelease, image} = release;
  return template + '@' + digest(JSON.stringify([name, repository, revision, seedSha256, seedSecrets, odooRelease, image])).toString('hex');
}

// A customer's company name is display text: 1–100 characters with no control characters or line breaks (audit run 7).
const validCompany = value => typeof value === 'string' && Boolean(value.trim()) && value.length <= 100 && !/[\u0000-\u001f\u007f]/.test(value);
export function managedSaasRoutes({ token, releases, mappedTemplate, mappedRepository, reserve, status, access, password, addressAvailable, lifecycle, users, retirement, restore, operations, updates, rollout, resources, sizing, sizingDefaults, steps, retry, database, sharedDatabases = null, demo = null }) {
  const base = '/api/internal/managed-saas';
  async function repositoryRelease(name) {
    // Demo engine: templates are an editable list (demoTemplateCatalog); otherwise the three SaaS packages.
    if (demo ? !demoTemplateId.test(name ?? '') : !['construction', 'property', 'fund'].includes(name)) return null;
    const mapping = demo ? await demo.templates.resolveRepository(name) : await mappedRepository?.(name);
    if (!mapping) return undefined;
    const release = mapping.source;
    return release && githubRepository.test(release.repository) && /^[1-9][0-9]*$/.test(release.repositoryId) &&
      /^[a-f0-9]{40}$/.test(release.revision) && /^[a-z0-9-]+$/.test(release.odooRelease) &&
      /@sha256:[a-f0-9]{64}$/.test(release.image) ? { ...release, package: name, bootstrapModule } : null;
  }
  return async (req, url, send) => {
    if (url.pathname !== base && !url.pathname.startsWith(base + '/')) return false;
    if (!token || !timingSafeEqual(digest(req.headers.authorization ?? ''), digest('Bearer ' + token))) {
      send(403, { error: 'Managed SaaS access denied.' });
      return true;
    }
    try {
      if (demo && (url.pathname === base + '/packages' || url.pathname.startsWith(base + '/packages/'))) {
        await demoTemplateRoute(demo, req, url, send, reserve);
        return true;
      }
      // Shared PostgreSQL servers for SaaS clients and their places (saas-shared-database.mjs), for Store Admin.
      if (url.pathname === base + '/shared-databases') {
        if (req.method !== 'GET') send(405, { error: 'Method not allowed.' });
        else if (!sharedDatabases) send(404, { error: 'Shared SaaS databases are not enabled.' });
        else send(200, await sharedDatabases());
        return true;
      }
      const match = instancePath.exec(url.pathname);
      const sizingAction = url.pathname === base + '/sizing-defaults' ? sizingDefaults :
        match?.[3] === '/sizing' && (input => sizing?.(match[2],input));
      if (sizingAction) {
        if (!['GET','POST'].includes(req.method)) send(405,{error:'Method not allowed.'});
        else {
          const input = req.method==='POST' ? await smallJson(req) : undefined;
          if (req.method==='POST' && (typeof input?.version!=='string' || !input.values || typeof input.values!=='object'))
            send(422,{error:'Reload settings before saving.'});
          else {
            const result = await sizingAction(input);
            send(result?.status ?? 404,result?.body ?? {error:'Sizing unavailable.'});
          }
        }
      } else if (url.pathname === base + '/resources') {
        if (req.method!=='GET') send(405,{error:'Method not allowed.'});
        else if (!resources) send(404,{error:'SaaS resource monitoring is unavailable.'});
        else send(200,await resources());
      } else if (url.pathname === base + '/rollout') {
        const solution=url.searchParams.get('solution') ?? 'construction';
        if (!['construction','property','fund'].includes(solution)) send(422,{error:'Choose a valid SaaS package.'});
        else if (!rollout) send(404,{error:'SaaS Kit rollouts are unavailable.'});
        else if (!['GET','POST'].includes(req.method)) send(405,{error:'Method not allowed.'});
        else {
          const input=req.method==='POST'?await smallJson(req,16384):null;
          if (input && (input.action==='cancel' ? !orderId.test(input.id || '') :
              input.action!=='start' || !/^[a-f0-9]{40}$/.test(input.release || '') ||
              (input.startAt!==null && (typeof input.startAt!=='string' ||
                !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.startAt))) ||
              !Array.isArray(input.targets) || !input.targets.length || input.targets.length>50 ||
              input.targets.some(t=>!t || !orderId.test(t.id || '') || typeof t.host!=='string' ||
                t.host.length>253 || !/^[a-f0-9]{40}$/.test(t.serving || '')) ||
              new Set(input.targets.map(t=>t.id)).size!==input.targets.length)) {
            send(422,{error:'Choose customers, a release, and a valid start time.'});
          } else {
            const [status,body]=await rollout(input,solution);
            send(status,body);
          }
        }
      } else if (url.pathname === base + '/address' && req.method === 'GET') {
        const label = url.searchParams.get('name');
        send(200, { available: validSaasSubdomain(label) && Boolean(await addressAvailable?.(label)) });
      } else if (url.pathname === base + '/source' && req.method === 'GET') {
        const name = url.searchParams.get('package');
        const repository = await repositoryRelease(name);
        const template = repository === undefined ? await mappedTemplate(name) : 'package:' + name;
        const release = repository === undefined ? managedRelease(releases, template) : repository;
        if (!release) send(404, { error: 'No approved SaaS release is registered.' });
        else send(200, { template: releaseReference(template, release) });
      } else if (url.pathname === base && req.method === 'POST') {
        const order = await smallJson(req);
        if (!order || order.restore !== undefined || typeof order.template !== 'string' || order.template.length > 120 || typeof order.id !== 'string' || !orderId.test(order.id) || req.headers['idempotency-key'] !== order.id ||
            !validCompany(order.company) ||
            typeof order.customerEmail !== 'string' || order.customerEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.customerEmail) ||
            ![1, 3, 6, 12, 24].includes(order.term) || !Number.isInteger(order.seats) || order.seats < 1 || order.seats > 1000 ||
            (order.odooSubdomain !== undefined && !validSaasSubdomain(order.odooSubdomain))) {
          send(422, { error: 'Invalid managed SaaS order.' });
        } else {
          const template = typeof order.template === 'string' ? order.template.split('@')[0] : '';
          const fromRepository = template.startsWith('package:');
          const release = fromRepository ? await repositoryRelease(template.slice(8)) : managedRelease(releases, template);
          const allowed = release && releaseReference(template, release) === order.template &&
            (fromRepository || await mappedTemplate(release.package) === template);
          const result = await reserve(order, allowed ? release : null);
          send(result.status, result.body);
        }
      } else {
        if (match?.[3] === '/updates') {
          const solution=url.searchParams.get('solution');
          if (solution!==null && !['construction','property','fund'].includes(solution)) send(422,{error:'Choose a valid SaaS package.'});
          else if (!updates) send(404,{error:'Subscription updates are unavailable.'});
          else if (!['GET','POST'].includes(req.method)) send(405,{error:'Method not allowed.'});
          else {
            const input=req.method==='POST' ? await smallJson(req) : null;
            if (req.method==='POST' && (!input || typeof input.confirmation!=='string' ||
                !/^[a-f0-9]{40}$/.test(input.release) || !/^[a-f0-9]{40}$/.test(input.serving)))
              send(422,{error:'Select the pinned release and confirm the Odoo hostname.'});
            else {
              const result=await updates(match[2],input,solution);
              send(result.status,result.body);
            }
          }
          return true;
        }
        if (['/backups','/logs','/usage'].includes(match?.[3])) {
          if (!operations) send(404,{error:'Subscription information unavailable.'});
          else if (req.method!=='GET') send(405,{error:'Method not allowed.'});
          else {
            const section=match[3].slice(1);
            const hours=section==='usage'?url.searchParams.get('hours') ?? '24':undefined;
            const result=await operations(match[2],section,hours);
            send(result.status,result.body);
          }
          return true;
        }
        if (match?.[3] === '/restore') {
          if (!restore) send(404,{error:'Backup restore is unavailable.'});
          else if (!['GET','POST'].includes(req.method)) send(405,{error:'Method not allowed.'});
          else {
            const input=req.method==='POST' ? await smallJson(req) : null;
            const action=input?.action;
            const valid=action==='activate' || action==='start' && orderId.test(input.id || '') &&
              /^[a-z0-9-]{1,63}$/.test(input.backupId || '') && validSaasSubdomain(input.odooSubdomain) &&
              typeof input.customerEmail==='string' && input.customerEmail.length<=254 &&
              /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.customerEmail) &&
              validCompany(input.company) &&
              [1,3,6,12,24].includes(input.term) && Number.isInteger(input.seats) && input.seats>=1 && input.seats<=1000;
            if (req.method==='POST' && !valid) send(422,{error:'Choose a backup and enter a valid Odoo address.'});
            else {
              const result=await restore(match[2],input);
              send(result.status,result.body);
            }
          }
          return true;
        }
        if (match?.[3] === '/retirement') {
          if (!retirement) send(404,{error:'Managed retirement unavailable.'});
          else if (!['GET','POST'].includes(req.method)) send(405,{error:'Method not allowed.'});
          else {
            const input=req.method==='POST' ? await smallJson(req) : null;
            if (req.method==='POST' && !['prepare','delete','discard','purge'].includes(input?.action)) send(422,{error:'Choose Prepare backup, Delete subscription, Discard or Delete retired subscription.'});
            else {
              const result=await retirement(match[2],input?.action,input?.confirmation);
              send(result.status,result.body);
            }
          }
          return true;
        }
        if (match?.[3] === '/retry') {
          if (!retry) send(404,{error:'Provisioning retry is unavailable.'});
          else if (req.method !== 'POST') send(405,{error:'Method not allowed.'});
          else {
            const input = await smallJson(req);
            if (!['same','release'].includes(input?.mode)) send(422,{error:'Choose Retry or Retry with the current release.'});
            else { const result = await retry(match[2],{mode:input.mode}); send(result.status,result.body); }
          }
          return true;
        }
        // Where the client's Production database is (a shared server or its own cluster) and, with POST
        // {reason: 'admin' | 'seats', seats?}, schedule its move to an own database (own-database-move.mjs).
        if (match?.[3] === '/database') {
          if (!database) send(404,{error:'Database placement is unavailable.'});
          else if (!['GET','POST'].includes(req.method)) send(405,{error:'Method not allowed.'});
          else {
            const input = req.method==='POST' ? await smallJson(req) : null;
            if (req.method==='POST' && (!['admin','seats'].includes(input?.reason) ||
                (input.seats!==undefined && !(Number.isInteger(input.seats) && input.seats>=1 && input.seats<=1000))))
              send(422,{error:'Choose a valid reason.'});
            else { const result = await database(match[2],input && {reason:input.reason,seats:input.seats}); send(result.status,result.body); }
          }
          return true;
        }
        if (match?.[3] === '/steps') {
          if (!steps) send(404,{error:'The provisioning step log is unavailable.'});
          else if (req.method !== 'GET') send(405,{error:'Method not allowed.'});
          else {
            const result = await steps(match[2]);
            send(result.status,result.body);
          }
          return true;
        }
        if (match?.[3] === '/users') {
          if (!users) send(404,{error:'User counts are unavailable.'});
          else if (req.method !== 'GET') send(405,{error:'Method not allowed.'});
          else {
            const result = await users(match[2]);
            send(result.status,result.body);
          }
          return true;
        }
        if (match?.[3] === '/lifecycle') {
          if (!lifecycle) send(404,{error:'Managed lifecycle unavailable.'});
          else if (!['GET','POST'].includes(req.method)) send(405,{error:'Method not allowed.'});
          else {
            const action = req.method === 'POST' ? (await smallJson(req))?.action : undefined;
            if (req.method === 'POST' && !['suspend','resume'].includes(action)) send(422,{error:'Choose Suspend or Resume.'});
            else {
              const result = await lifecycle(match[2],action);
              send(result.status,result.body);
            }
          }
          return true;
        }
        if (match?.[3] === '/remove') {
          if (!demo) send(404,{error:'Managed SaaS instance unavailable.'});
          else if (req.method !== 'POST') send(405,{error:'Method not allowed.'});
          else {
            const confirmation = (await smallJson(req))?.confirmation;
            if (typeof confirmation !== 'string' || !confirmation || confirmation.length > 253) send(422,{error:'Type the exact demo hostname to confirm.'});
            else { const result = await demo.remove(match[2],confirmation); send(result.status,result.body); }
          }
          return true;
        }
        if (match?.[3] === '/password') {
          if (!password) send(404,{error:'Managed password reset unavailable.'});
          else if (req.method !== 'POST') send(405,{error:'Method not allowed.'});
          else { const result = await password(match[2]); send(result.status,result.body); }
          return true;
        }
        const result = match && (req.method === 'GET' && match[3] !== '/access'
          ? await status(match[2], match[3] === '/details')
          : req.method === 'POST' && match[3] === '/access' ? await access(match[2]) : null);
        send(result?.status ?? 404, result?.body ?? { error: 'Managed SaaS instance unavailable.' });
      }
    } catch (error) {
      send(error.status || 503, { error: error.status ? error.message : 'Managed SaaS provisioning is temporarily unavailable.' });
    }
    return true;
  };
}

// Git objects are handled in a bare temporary repository. Addon files are never checked out.
// Git configuration for one session. `access` is one installation token for every GitHub repository,
// or {accounts: {login: token}} when a SaaS Kit lives on another account (github.packageAccounts):
// each token is then sent only to https://github.com/<login>/, so no account sees another's token.
export function managedGitConfig(access) {
  const header = token => 'Authorization: Basic ' + Buffer.from('x-access-token:' + token).toString('base64');
  const entries = typeof access === 'string'
    ? [['http.https://github.com/.extraHeader', header(access)]]
    : Object.entries(access?.accounts || {}).map(([login, token]) => {
      if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(login) || typeof token !== 'string' || !token) throw Error('Invalid Git access.');
      return ['http.https://github.com/' + login + '/.extraHeader', header(token)];
    });
  if (!entries.length) throw Error('Invalid Git access.');
  entries.push(['http.followRedirects', 'false']);
  return Object.fromEntries([['GIT_CONFIG_COUNT', String(entries.length)],
    ...entries.flatMap(([key, value], index) => [['GIT_CONFIG_KEY_' + index, key], ['GIT_CONFIG_VALUE_' + index, value]])]);
}

export async function withManagedGit(access, operation, date) {
  const config = managedGitConfig(access);
  const path = await mkdtemp(join(tmpdir(), 'hmlab-saas-'));
  try {
    const run = async (input, args) => {
      const command = exec('git', args, {
        cwd: path, timeout: 45000, maxBuffer: 1024 * 1024,
        env: { PATH: process.env.PATH, HOME: path, ...(date && {GIT_AUTHOR_DATE:date,GIT_COMMITTER_DATE:date}), GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0',
          ...config }
      });
      if (input !== undefined) {
        command.child.stdin.on('error', () => {});
        command.child.stdin.end(input);
      }
      return (await command).stdout.trim();
    };
    const git = (...args) => run(undefined, args);
    git.withInput = (input, ...args) => run(input, args);
    await git('init', '--bare', '--quiet');
    return await operation(git);
  } finally { await rm(path, { recursive:true, force:true }); }
}

export async function seedManagedRepository({ source, revision, target, initialHead, access }) {
  try {
    return await withManagedGit(access,async git=>{
      await git('fetch', '--no-tags', '--depth=1', 'https://github.com/' + source + '.git', revision);
      const tree = await git('rev-parse', 'FETCH_HEAD^{tree}');
      await git('fetch', '--no-tags', '--depth=1', 'https://github.com/' + target + '.git', initialHead);
      const targetUrl = 'https://github.com/' + target + '.git';
      const heads = new Map((await git('ls-remote', '--heads', targetUrl, 'refs/heads/main', 'refs/heads/PRD'))
        .split('\n').filter(Boolean).map(line => line.split('\t').reverse()));
      const existing = heads.get('refs/heads/PRD');
      if (existing && existing === heads.get('refs/heads/main')) {
        if (existing !== initialHead) await git('fetch', '--no-tags', '--depth=1', targetUrl, existing);
        if (await git('rev-parse', 'FETCH_HEAD^{tree}') === tree) return existing;
      }
      if (heads.has('refs/heads/PRD') || (heads.has('refs/heads/main') && heads.get('refs/heads/main') !== initialHead))
        throw Error('The managed repository was modified.');
      const commit = await git('-c', 'user.name=HMLAB SaaS', '-c', 'user.email=saas@odootec.com',
        'commit-tree', tree, '-p', initialHead, '-m', 'Seed the approved SaaS release');
      await git('push', '--atomic', targetUrl, commit + ':refs/heads/main', commit + ':refs/heads/PRD');
      return commit;
    });
  } catch {
    throw Error('Could not seed the private managed repository.');
  }
}

// Demo engine template administration on the internal token API (docs/demos-portal/ENGINE-API.md).
const demoSource = source => source && typeof source === 'object' && typeof source.repository === 'string' &&
  githubRepository.test(source.repository) && typeof source.ref === 'string' && /^[a-z0-9][a-z0-9._/-]{0,119}$/i.test(source.ref) &&
  (source.commitSha === undefined || /^[a-f0-9]{40}$/.test(source.commitSha)) &&
  typeof source.odooRelease === 'string' && /^[a-z0-9-]{1,40}$/.test(source.odooRelease);
const demoUuid = new RegExp('^' + uuid + '$');

export async function demoTemplateRoute(demo, req, url, send, reserve) {
  const base = '/api/internal/managed-saas/packages';
  const releases = () => demo.odooReleases().map(({ id, version, edition }) => ({ id, version, edition }));
  if (url.pathname === base) {
    if (req.method === 'GET') return send(200, { packages: await demo.templates.list(), releases: releases() });
    if (req.method !== 'PATCH') return send(405, { error: 'Method not allowed.' });
    const id = url.searchParams.get('package');
    const input = await smallJson(req);
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    if (!demoTemplateId.test(id ?? '') || !name || name.length > 60 || typeof input.disabled !== 'boolean' ||
        (input.source !== null && !demoSource(input.source)) ||
        (input.revision !== null && (typeof input.revision !== 'string' || !demoUuid.test(input.revision))) ||
        (input.source && !releases().some(release => release.id === input.source.odooRelease)))
      return send(422, { error: 'Enter a template name, a GitHub repository, a branch or commit, and a supported Odoo version.' });
    const pinned = input.source === null ? null : await demo.resolveSource(input.source);
    if (!await demo.templates.save(id, { name, disabled: input.disabled, source: pinned }, input.revision))
      return send(409, { error: 'The template changed. Reload the templates and try again.' });
    return send(200, { saved: true, source: pinned });
  }
  if (url.pathname === base + '/repositories') {
    if (req.method !== 'GET') return send(405, { error: 'Method not allowed.' });
    return send(200, await demo.repositories());
  }
  if (url.pathname === base + '/branches') {
    if (req.method !== 'GET') return send(405, { error: 'Method not allowed.' });
    const repository = url.searchParams.get('repository');
    if (!demoSource({ repository, ref: 'main', odooRelease: 'x' })) return send(422, { error: 'Choose a GitHub repository.' });
    return send(200, await demo.branches(repository));
  }
  if (url.pathname === base + '/commits') {
    if (req.method !== 'GET') return send(405, { error: 'Method not allowed.' });
    const repository = url.searchParams.get('repository'), ref = url.searchParams.get('ref');
    const page = Number(url.searchParams.get('page') ?? 1);
    if (!demoSource({ repository, ref, odooRelease: 'x' }) || !Number.isSafeInteger(page) || page < 1 || page > 1000)
      return send(422, { error: 'Enter a GitHub repository and branch or commit.' });
    return send(200, await demo.listCommits({ repository, ref, page }));
  }
  if (url.pathname === base + '/test') {
    if (req.method !== 'POST') return send(405, { error: 'Method not allowed.' });
    const order = await smallJson(req);
    if (!order || typeof order.id !== 'string' || !demoUuid.test(order.id) || req.headers['idempotency-key'] !== order.id ||
        !demoTemplateId.test(order.package ?? '') || !demoSource(order.source) ||
        !validCompany(order.company) ||
        typeof order.customerEmail !== 'string' || order.customerEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.customerEmail) ||
        !validSaasSubdomain(order.odooSubdomain))
      return send(422, { error: 'Invalid template test request.' });
    if (!await demo.templates.get(order.package)) return send(404, { error: 'Unknown demo template.' });
    const release = { ...await demo.resolveSource(order.source), package: order.package, bootstrapModule };
    const result = await reserve({ id: order.id, template: 'test:' + order.package + '@' + release.revision,
      company: order.company, customerEmail: order.customerEmail, term: 1, seats: 1, odooSubdomain: order.odooSubdomain }, release);
    return send(result.status, result.body);
  }
  return send(404, { error: 'Page not found.' });
}
