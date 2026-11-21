import {useEffect,useMemo,useRef,useState} from 'react';
import type {Project} from '../projects';
import {Icon} from '../console/ui';
import type {Navigate} from '../Workspace';

import {jumpOptions,type JumpOption} from './jump';

export function JumpTo({projects,demo,navigate}:{projects:Project[];demo:boolean;navigate:Navigate}){
 void demo;
 const input=useRef<HTMLInputElement>(null),[query,setQuery]=useState(''),[open,setOpen]=useState(false),[active,setActive]=useState(0);
 const options=useMemo(()=>jumpOptions(projects,query),[projects,query]);
 const mac=typeof navigator!=='undefined'&&/Mac|iPhone|iPad/.test(navigator.platform||navigator.userAgent);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();input.current?.focus();input.current?.select();setOpen(true);}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[]);
 function go(option:JumpOption){navigate(option.project,option.branch);setQuery('');setOpen(false);input.current?.blur();}
 function keys(event:React.KeyboardEvent<HTMLInputElement>){
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();setOpen(true);if(options.length)setActive((active+(event.key==='ArrowDown'?1:options.length-1))%options.length);}
  else if(event.key==='Enter'&&open&&options[active]){event.preventDefault();go(options[active]);}
  else if(event.key==='Escape'){setOpen(false);input.current?.blur();}
 }
 const expanded=open&&options.length>0;
 return <div className="cc-jump"><Icon name="search"/>
  <input ref={input} role="combobox" aria-expanded={expanded} aria-controls="cc-jump-list" aria-autocomplete="list" aria-activedescendant={expanded?'cc-jump-'+active:undefined} aria-label="Jump to a project or branch" placeholder="Jump to project or branch…" value={query}
   onChange={e=>{setQuery(e.target.value);setOpen(true);setActive(0);}} onFocus={()=>setOpen(true)} onBlur={()=>setOpen(false)} onKeyDown={keys}/>
  <kbd aria-hidden="true">{mac?'⌘K':'Ctrl K'}</kbd>
  {expanded&&<ul id="cc-jump-list" role="listbox" aria-label="Projects and branches">{options.map((option,index)=><li key={option.project+'/'+option.branch} id={'cc-jump-'+index} role="option" aria-selected={index===active} onMouseDown={e=>{e.preventDefault();go(option);}} onMouseEnter={()=>setActive(index)}><strong>{option.label}</strong><small>{option.detail}</small></li>)}</ul>}
 </div>;
}
