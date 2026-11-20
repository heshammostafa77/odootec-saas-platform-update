import test from 'node:test';
import assert from 'node:assert/strict';
import {parseNotifications,unread} from '../src/notifications.ts';

test('notifications keep only safe GitHub links and count those after "mark all as read"',()=>{
 const items=parseNotifications({notifications:[
  {id:'a',creator:'sara',project:'sara-erp',repository:'owner/sara-erp',repositoryUrl:'https://github.com/owner/sara-erp',accessUrl:'https://github.com/owner/sara-erp/settings/access',createdAt:'2026-11-20T10:00:00Z',githubAccess:'missing'},
  {id:'b',creator:'omar',project:'omar-erp',repository:'owner/omar-erp',repositoryUrl:'javascript:alert(1)',accessUrl:'https://evil.example/settings',createdAt:'bad',githubAccess:'weird'},
  {id:7}]});
 assert.equal(items.length,2,'malformed entries are dropped');
 assert.equal(items[0].githubAccess,'missing');assert.equal(items[1].repositoryUrl,null);assert.equal(items[1].accessUrl,null);assert.equal(items[1].githubAccess,'unknown');
 assert.deepEqual(unread(items,0).map(i=>i.id),['a']);assert.equal(unread(items,Date.parse('2026-11-21')).length,0);
 assert.throws(()=>parseNotifications({}));
});
