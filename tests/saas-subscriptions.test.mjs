import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import test from 'node:test';
import {saasSubscriptionRoutes} from '../chart/app/saas-subscriptions.mjs';

test('only the owner manages grants and viewers can read only while granted', async () => {
  const users = new Map();
  let reads = 0;
  const origin = 'https://portal.example.test';
  const projects = {
    identity: req => req.session,
    isOwner: req => req.session?.id === 1,
    isOwnerIdentity: profile => profile.id === 1,
    lookupGithubUser: async login => login === 'reviewer' ? {id:42, login} : null
  };
  const viewers = {
    hasViewer: async id => users.has(id),
    list: async () => [...users.values()],
    grant: async profile => users.set(profile.id, profile),
    revoke: async id => users.delete(id)
  };
  const id = '2f1db241-4a04-4689-93a1-d17b94ac2360';
  const {route,canView} = saasSubscriptionRoutes({
    viewers, projects, origin, storeUrl:'https://store.example.test', token:'report-test-token',
    fetcher: async (url, options) => {
      reads++;
      assert.equal(options.headers.Authorization,'Bearer report-test-token');
      if (url.searchParams.has('id')) {
        assert.equal(url.href,'https://store.example.test/api/internal/saas-subscriptions?id='+id);
        return Response.json({subscription:{id,company:'Example customer'}});
      }
      if (url.searchParams.has('q')) {
        assert.equal(url.href,'https://store.example.test/api/internal/saas-subscriptions?page=1&q=Odoo+Construction');
      } else {
        assert.equal(url.href,'https://store.example.test/api/internal/saas-subscriptions?page=1');
      }
      return Response.json({subscriptions:[{company:'Example customer'}],hasMore:false});
    }
  });
  const report = '/api/saas-subscriptions';
  const access = '/api/admin/saas-subscription-viewers';
  const owner = {id:1,login:'owner'}, reviewer = {id:42,login:'reviewer'};
  async function call(path, session, method='GET', body, site=origin) {
    const req=Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    Object.assign(req,{session,method,headers:{origin:site,'x-hmlab-project':'1','content-type':'application/json'}});
    let response;
    assert.equal(await route(req,new URL(path,origin),(code,data)=>{response={code,data};}),true);
    return response;
  }
  assert.equal((await call(report,null)).code,403);
  assert.equal((await call(report,reviewer)).code,403);
  assert.equal((await call(access,reviewer,'POST',{login:'reviewer'})).code,403);
  assert.equal((await call(access,owner,'POST',{login:'reviewer'},'https://other.example')).code,403);
  assert.equal(reads,0);
  assert.equal((await call(access,owner,'POST',{login:'reviewer'})).code,200);
  assert.equal(await canView({id:42,login:'renamed'}),true);
  assert.equal(await canView({id:43,login:'reviewer'}),false);
  assert.equal((await call(access,reviewer)).code,403);
  assert.equal((await call(report,reviewer,'POST')).code,405);
  assert.equal((await call(report,reviewer)).data.subscriptions[0].company,'Example customer');
  assert.equal((await call(report+'?q=Odoo+Construction',reviewer)).code,200);
  assert.equal((await call(report+'?q='+'a'.repeat(121),reviewer)).code,422);
  assert.equal((await call(report+'?id='+id,reviewer)).data.subscription.id,id);
  assert.equal((await call(report+'?id=invalid',reviewer)).code,422);
  assert.equal((await call(access,owner,'DELETE',{id:'42'})).code,200);
  assert.equal((await call(report+'?id='+id,reviewer)).code,403);
  assert.equal((await call(report,owner)).code,200);
  assert.equal(reads,4);
});
