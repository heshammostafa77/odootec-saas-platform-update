import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {jumpOptions} from '../src/cc/jump.ts';

const projects=[
 {name:'acme',displayName:'acme-erp',branch:'PRD',staging:[{branch:'STG-sales'},{branch:'STG-hr'}]},
 {name:'beta',displayName:'beta-shop',branch:'main',staging:[]},
];

test('jump box lists projects and their Staging branches from the loaded catalogue',()=>{
 const all=jumpOptions(projects,'');
 assert.deepEqual(all.map(o=>o.label),['acme-erp','acme-erp / STG-sales','acme-erp / STG-hr','beta-shop']);
 assert.deepEqual(all[0],{label:'acme-erp',detail:'Project · Production PRD',project:'acme',branch:''});
 assert.equal(all[1].branch,'STG-sales');
});

test('jump box matching ignores case and surrounding spaces and is capped',()=>{
 assert.deepEqual(jumpOptions(projects,'  SALES ').map(o=>o.branch),['STG-sales']);
 assert.deepEqual(jumpOptions(projects,'shop').map(o=>o.project),['beta']);
 assert.equal(jumpOptions(projects,'zzz').length,0);
 assert.equal(jumpOptions(projects,'',2).length,2);
});

test('each redesign stylesheet is scoped to its own build and shared rules only to redesigns',()=>{
 const ss=readFileSync(new URL('../src/ss/ss.css',import.meta.url),'utf8'),cc=readFileSync(new URL('../src/cc/cc.css',import.meta.url),'utf8'),shared=readFileSync(new URL('../src/redesign.css',import.meta.url),'utf8'),pb=readFileSync(new URL('../src/pb/pb.css',import.meta.url),'utf8');
 const selectors=css=>css.replace(/\/\*[\s\S]*?\*\//g,'').split('}').map(rule=>rule.split('{')[0].trim()).filter(sel=>sel&&!sel.startsWith('@media')&&!sel.startsWith('@keyframes'));
 for(const sel of selectors(cc))assert.match(sel,/data-design="cc"/,sel);
 for(const sel of selectors(pb))assert.match(sel,/data-design="pb"/,sel);
 for(const sel of selectors(ss))assert.match(sel,/data-design="ss"/,sel);
 for(const sel of selectors(shared))assert.match(sel,/data-design="pb"\], \[data-design="cc"\], \[data-design="ss"\]/,sel);
});
