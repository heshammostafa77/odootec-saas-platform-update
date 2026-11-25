import test from 'node:test';import assert from 'node:assert/strict';
import {parseConnectUsers,canConnectAs,connectAsHref,filterConnectUsers,connectUsersUrl} from '../src/connect-as.ts';
test('Odoo users for Connect as are parsed defensively',()=>{
 const data=parseConnectUsers({supported:true,users:[{id:2,login:'admin',name:'Administrator',admin:true},{id:9,login:'p@example.com',name:'',share:true},{id:0,login:'x'},{id:3,login:''},null]});
 assert.deepEqual(data,{supported:true,limited:false,users:[{id:2,login:'admin',name:'Administrator',share:false,admin:true},{id:9,login:'p@example.com',name:'p@example.com',share:true,admin:false}]});
 assert.throws(()=>parseConnectUsers({users:[]}),/unavailable/);
 assert.equal(parseConnectUsers({supported:false,users:[]}).supported,false);
});
test('Connect as links extend only the portal Connect page and name the user id',()=>{
 assert.equal(canConnectAs('/github/connect?project=kfc'),true);
 assert.equal(canConnectAs('https://kfc.example.com'),false);
 assert.equal(canConnectAs(null),false);
 assert.equal(connectAsHref('/github/connect?project=kfc&environment=STG-1',{id:7,login:'s',name:'S',share:false,admin:false}),'/github/connect?project=kfc&environment=STG-1&as=7');
 assert.equal(connectUsersUrl('kfc','STG 1'),'/api/project-connect-users?project=kfc&branch=STG+1');
});
test('the user search matches name or login, case-insensitively',()=>{
 const users=[{id:1,login:'sara@example.com',name:'Sara',share:false,admin:false},{id:2,login:'omar',name:'Omar Portal',share:true,admin:false}];
 assert.deepEqual(filterConnectUsers(users,'PORTAL').map(u=>u.id),[2]);
 assert.deepEqual(filterConnectUsers(users,'example').map(u=>u.id),[1]);
 assert.equal(filterConnectUsers(users,'  ').length,2);
});
