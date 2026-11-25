import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const css=readFileSync(new URL('../src/console/responsive.css',import.meta.url),'utf8');
const main=readFileSync(new URL('../src/main.tsx',import.meta.url),'utf8');
const backups=readFileSync(new URL('../src/Backups.tsx',import.meta.url),'utf8');

test('narrow-window rules load after the console theme and only touch the classic design',()=>{
 assert.ok(main.indexOf("'./console/responsive.css'")>main.indexOf("'./console/console.css'"));
 const selectors=css.replace(/\/\*[\s\S]*?\*\//g,'').match(/[^{}@]+(?=\{)/g).map(s=>s.trim()).filter(s=>s&&!/^(media|container) /.test(s));
 for(const group of selectors)for(const s of group.split(','))assert.match(s.trim(),/^:root\[data-design="classic"\] body\.console /,s);
});

test('toolbars wrap instead of hiding items behind a hidden scrollbar',()=>{
 assert.match(css,/\.clone-toolbar \.branch-tools \{ flex-wrap: wrap; overflow: visible; \}/);
 assert.match(css,/\.branch-tabs \{ flex-wrap: wrap; overflow: visible; \}/);
 assert.match(css,/\.project-nav \{[^}]*flex-wrap: wrap; overflow: visible;/);
});

test('stacked backup cards label each cell with the table header text',()=>{
 const headers=JSON.parse(backups.match(/\{(\['Time \(UTC\)'[^\]]*\])\.map/)[1].replace(/'/g,'"'));
 assert.equal(headers.length,10);
 headers.forEach((h,i)=>{if(h&&h!=='Comment')assert.ok(css.includes(`td:nth-child(${i+1})::before { content: "${h}"; }`),h);});
 assert.match(css,/@container \(max-width: 880px\)/);
 assert.match(css,/td:last-child a \{ white-space: nowrap; \}/);
});
