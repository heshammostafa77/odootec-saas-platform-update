import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedAgo,cloneLockedReason,creatorAccessUrl,parseCreatorAccess} from '../src/creator-access.ts';

test('Clone is locked only while a creator is waiting for GitHub access',()=>{
 const waiting=parseCreatorAccess({required:true,repository:'owner/sara-erp',githubAccess:'missing',checkedAt:'2026-11-20T10:00:00Z'});
 assert.equal(waiting.repository,'owner/sara-erp');assert.match(cloneLockedReason(waiting),/after you have access/);
 assert.equal(cloneLockedReason(parseCreatorAccess({required:true,repository:'owner/sara-erp',githubAccess:'granted'})),'');
 assert.equal(cloneLockedReason(parseCreatorAccess({required:false})),'');assert.equal(cloneLockedReason(undefined),'');
 const odd=parseCreatorAccess({required:true,repository:'<script>',githubAccess:'maybe',checkedAt:'later'});
 assert.equal(odd.repository,null);assert.equal(odd.githubAccess,'unknown');assert.equal(odd.checkedAt,null);
 assert.throws(()=>parseCreatorAccess(null));
 assert.equal(creatorAccessUrl('sara-erp',true),'/api/project-github-access?project=sara-erp&refresh=1');
 const at=Date.parse('2026-11-20T10:00:00Z');
 assert.equal(checkedAgo('2026-11-20T10:00:00Z',at+20000),'Checked just now');assert.equal(checkedAgo('2026-11-20T10:00:00Z',at+120000),'Checked 2 minutes ago');
});
