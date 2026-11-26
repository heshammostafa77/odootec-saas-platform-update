import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mailStateLabel,mailText,parseMailBody,parseMails} from '../src/staging-mails.ts';

// A tiny document: enough DOM for mailText (no DOM library in the UI's dev dependencies).
function el(tag,children=[],attrs={}){const node={nodeType:1,tagName:tag,attrs,childNodes:children,parent:null,
 getAttribute:name=>attrs[name]??null,remove(){const list=this.parent.childNodes;list.splice(list.indexOf(this),1);},
 get textContent(){return this.childNodes.map(c=>c.textContent).join('');}};children.forEach(c=>c.parent=node);return node;}
const t=value=>({nodeType:3,textContent:value});
function doc(body){const all=[];const visit=n=>{if(n.nodeType===1){all.push(n);n.childNodes.forEach(visit);}};
 return {body,querySelectorAll(selector){all.length=0;visit(body);const tags=selector.toUpperCase().split(',');
  return {forEach:fn=>all.filter(n=>selector==='a[href]'?n.tagName==='A'&&n.attrs.href:selector==='[style]'?Boolean(n.attrs.style):tags.includes(n.tagName)).forEach(fn)};}};}

test('mail bodies become plain text with their links; scripts and styles never appear',()=>{
 const body=el('BODY',[el('SCRIPT',[t('alert(1)')]),el('STYLE',[t('p{color:red}')]),el('P',[t('Hello   Ana,')]),el('P',[t('Please '),el('A',[t('accept the invitation')],{href:'https://stg.example/web/signup?token=x'}),t('.')]),
  el('A',[t('mail me')],{href:'mailto:a@example.com'}),el('A',[t('javascript')],{href:'javascript:alert(1)'}),el('A',[t('again')],{href:'https://stg.example/web/signup?token=x'})]);
 const out=mailText('<ignored>',()=>doc(body));
 assert.equal(out.text,'Hello Ana,\n\nPlease accept the invitation.\nmail mejavascriptagain');
 assert.deepEqual(out.links,[{text:'accept the invitation',href:'https://stg.example/web/signup?token=x'}],'only http(s), once');
 assert.ok(!out.text.includes('alert')&&!out.text.includes('color'));
});
test('the list and body parsers keep well-formed data only',()=>{
 const list=parseMails({installed:true,total:3,limit:100,mails:[{id:1,state:'exception',subject:'Hi',attachments:['a.pdf',3]},{id:'x'}]});
 assert.equal(list.mails.length,1);assert.deepEqual(list.mails[0].attachments,['a.pdf']);
 assert.throws(()=>parseMails({mails:[]}),/unavailable/);
 assert.equal(parseMailBody({id:5,body:'<p>x</p>'},5),'<p>x</p>');assert.throws(()=>parseMailBody({id:6,body:'x'},5),/unavailable/);
 assert.equal(mailStateLabel('exception'),'Not sent (Staging)');
});
test('the Mails tab is shown for Staging only and bodies are never rendered as HTML',()=>{
 const workspace=readFileSync(new URL('../src/Workspace.tsx',import.meta.url),'utf8'),mails=readFileSync(new URL('../src/Mails.tsx',import.meta.url),'utf8');
 assert.match(workspace,/\.filter\(tab=>tab!=='Mails'\|\|kind==='Staging'\)/);
 assert.match(workspace,/route\.tab==='mails'\?\(found&&kind==='Staging'\?<Mails /);
 assert.doesNotMatch(mails,/dangerouslySetInnerHTML|srcDoc|<iframe/);
 assert.match(mails,/<pre className="mail-body">\{content\.text/);
});

// Chrome hung on 2026-11-26: Mails passed useRemote an inline parse function, which restarted the request on every
// render. useRemote now reads parse through a ref, and no screen passes an inline parse function.
test('a new parse function on each render never restarts a useRemote request',()=>{
 const hook=readFileSync(new URL('../src/useRemote.ts',import.meta.url),'utf8');
 assert.match(hook,/parseRef=useRef\(parse\);\n parseRef\.current=parse;/);
 assert.match(hook,/const data=parseRef\.current\(value\);/);
 assert.match(hook,/\},\[url,demo,enabled,timeoutMs\]\);/,'parse is not a dependency');
 const mails=readFileSync(new URL('../src/Mails.tsx',import.meta.url),'utf8');
 assert.match(mails,/const parseBody=useCallback\(\(value:unknown\)=>parseMailBody\(value,mail\.id\),\[mail\.id\]\);/);
 assert.match(mails,/const content=useMemo\(/);
});
test('no screen passes an inline parse function to useRemote',async()=>{
 const {readdirSync}=await import('node:fs');
 const files=[...readdirSync(new URL('../src/',import.meta.url)).map(f=>'../src/'+f),...readdirSync(new URL('../src/console/',import.meta.url)).map(f=>'../src/console/'+f)].filter(f=>/\.tsx?$/.test(f));
 for(const file of files){
  const source=readFileSync(new URL(file,import.meta.url),'utf8');
  for(const call of source.matchAll(/useRemote\(/g)){
   // second argument: skip the URL expression up to the first top-level comma
   let depth=0,i=call.index+'useRemote('.length;for(;i<source.length;i++){const c=source[i];if('([{'.includes(c))depth++;else if(')]}'.includes(c))depth--;else if(c===','&&depth===0)break;}
   const rest=source.slice(i+1,i+80);
   assert.doesNotMatch(rest,/^\s*(\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/,file+': inline parse function in useRemote');
  }
 }
});

test('History shows commit messages without the platform trailer lines',async()=>{
 const {commitText}=await import('../src/branch-history.ts');
 assert.equal(commitText('Merge STG-1 into PRD via OdooTec\n\nMerged-by: heshammostafa07'),'Merge STG-1 into PRD via OdooTec');
 assert.equal(commitText('Roll back PRD to aaaaaaa via OdooTec\n\nUndoes bbbbbbb: x\n\nRolled-back-by: owner'),'Roll back PRD to aaaaaaa via OdooTec\n\nUndoes bbbbbbb: x');
 assert.equal(commitText('Fix totals\n\nDetails'),'Fix totals\n\nDetails');
 const workspace=readFileSync(new URL('../src/Workspace.tsx',import.meta.url),'utf8');
 assert.match(workspace,/title=\{commitText\(commit\.message\)\}/);
});
test('the hidden preview line and its invisible padding are not shown',()=>{
 const pad='\u034f \u200b'.repeat(20);
 const body=el('BODY',[el('DIV',[t('Test 6.6 preview'+pad)],{style:'display:none;font-size:1px;max-height:0'}),el('P',[t('Test 6.6 message'+'\u200b')])]);
 assert.equal(mailText('<ignored>',()=>doc(body)).text,'Test 6.6 message');
});
