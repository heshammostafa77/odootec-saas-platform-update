import {useEffect,useRef,useState} from 'react';
import {redesign,commandConsole} from './design';

const paths:Record<string,string>={
 Clone:'M5 4h12v14H5z M9 4V2h12v14h-4 M8 8h6 M8 11h6 M8 14h3',
 Fork:'M6 5v12 M18 5v3a6 6 0 0 1-6 6H6',
 Merge:'M6 5v12 M18 5v3a6 6 0 0 0-6 6H6',
 SSH:'M3 5h18v14H3z M7 9l3 3-3 3 M13 15h4',
 SQL:'M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 4 16 4 16 0V6 M4 12c0 4 16 4 16 0',
 Submodule:'M3 6l9-4 9 4v12l-9 4-9-4z M3 6l9 4 9-4 M12 10v12 M7 4l10 4',
 Delete:'M4 6h16 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 9v9 M14 9v9',
 Copy:'M9 4H5v17h13v-4 M9 3h11v13H9z M12 7h5 M12 10h5',
 Check:'M4 12l5 5L20 6',
 Promote:'M12 20V5 M6 11l6-6 6 6 M5 20h14',
 Lock:'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4'
};
function Icon({name}:{name:string}){return <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={paths[name]}/>{['Fork','Merge'].includes(name)&&<><circle cx="6" cy="3" r="2"/><circle cx="6" cy="20" r="2"/><circle cx="18" cy="3" r="2"/></>}</svg>;}
// Promote (Make Production): a Development branch becomes the Production branch; shown only when offered.
type Action='Fork'|'Merge'|'Delete'|'Promote';
const label=(name:string)=>name==='Promote'?'Make Production':name;
// cloneLocked: why Clone is unavailable (a project creator without GitHub access yet); empty when it works.
export function BranchToolbar({command,onAction,canFork,canMerge,canDelete,canPromote=false,cloneLocked=''}:{command:string;onAction:(action:Action)=>void;canFork:boolean;canMerge:boolean;canDelete:boolean;canPromote?:boolean;cloneLocked?:string}){
 const input=useRef<HTMLInputElement>(null),[copyStatus,setCopyStatus]=useState('');
 useEffect(()=>setCopyStatus(''),[command]);
 async function copy(){try{await navigator.clipboard.writeText(command);setCopyStatus('Command copied');}catch{input.current?.focus();input.current?.select();setCopyStatus('Select and copy the command');}}
 const enabled:Record<string,boolean>={Fork:canFork,Merge:canMerge,Delete:canDelete,Promote:canPromote};
 if(redesign)return <PipelineActions command={command} onAction={onAction} enabled={enabled} cloneLocked={cloneLocked} menu={commandConsole}/>;
 return <div className="branch-clone clone-toolbar"><nav className="branch-tools" aria-label="Branch actions">
  {cloneLocked?<button type="button" className="menu-item clone-locked" disabled title={cloneLocked}><Icon name="Lock"/>Clone</button>:<button type="button" className="menu-item clone-active" aria-current="page" onClick={()=>{input.current?.focus();input.current?.select();}}><Icon name="Clone"/>Clone</button>}
  {canPromote&&<button type="button" className="menu-item" onClick={()=>onAction('Promote')}><Icon name="Promote"/>{label('Promote')}</button>}
  {['Fork','Merge','SSH','SQL','Submodule','Delete'].map(name=>enabled[name]?<button key={name} type="button" className="menu-item" onClick={()=>onAction(name as Action)}><Icon name={name}/>{name}</button>:<button key={name} type="button" className="menu-item" disabled title={['SSH','SQL','Submodule'].includes(name)?'Unavailable in this portal':name+' is unavailable for this branch'}><Icon name={name}/>{name}</button>)}
 </nav>{cloneLocked?<p className="clone-locked-note">{cloneLocked}</p>:<><div className="clone-command-row"><button type="button" className="clone-copy" aria-label="Copy Git clone command" title={copyStatus||'Copy command'} onClick={()=>void copy()}><Icon name={copyStatus==='Command copied'?'Check':'Copy'}/></button><input ref={input} readOnly aria-label="Git clone command" value={command}/></div><span className="sr-only" role="status">{copyStatus}</span></>}</div>;
}

// Redesigns: Clone opens a small panel with the command; SSH/SQL/Submodule are not offered here.
// Command Console (menu) groups Fork/Merge/Delete under an Actions menu; Pipeline Board shows them as buttons.
function usePopover(){
 const ref=useRef<HTMLDivElement>(null),[open,setOpen]=useState(false);
 useEffect(()=>{if(!open)return;const close=(e:MouseEvent|KeyboardEvent)=>{if(e instanceof KeyboardEvent?e.key==='Escape':!ref.current?.contains(e.target as Node))setOpen(false);};document.addEventListener('mousedown',close);document.addEventListener('keydown',close);return()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',close);};},[open]);
 return {ref,open,setOpen};
}
function ActionsMenu({onAction,enabled}:{onAction:(action:Action)=>void;enabled:Record<string,boolean>}){
 const menu=usePopover(),items=useRef<(HTMLButtonElement|null)[]>([]);
 const names:Action[]=enabled.Promote?['Fork','Merge','Promote','Delete']:['Fork','Merge','Delete'];
 useEffect(()=>{if(menu.open)items.current.find(item=>item&&!item.disabled)?.focus();},[menu.open]);
 function move(event:React.KeyboardEvent){if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return;event.preventDefault();const live=items.current.filter((item):item is HTMLButtonElement=>Boolean(item&&!item.disabled));const at=live.indexOf(document.activeElement as HTMLButtonElement);const next=live[(at+(event.key==='ArrowDown'?1:live.length-1))%live.length];next?.focus();}
 return <div className="pb-clone cc-actions" ref={menu.ref}><button type="button" className="pb-button" aria-haspopup="menu" aria-expanded={menu.open} aria-controls="cc-actions-menu" onClick={()=>menu.setOpen(!menu.open)}>Actions ▾</button>
  {menu.open&&<div className="pb-clone-panel cc-menu" id="cc-actions-menu" role="menu" aria-label="Branch actions" onKeyDown={move}>{names.map((name,index)=><button key={name} ref={item=>{items.current[index]=item;}} type="button" role="menuitem" className={'cc-menu-item'+(name==='Delete'?' pb-danger':'')} disabled={!enabled[name]} title={enabled[name]?undefined:name+' is unavailable for this branch'} onClick={()=>{menu.setOpen(false);onAction(name);}}><Icon name={name}/>{name==='Fork'?'Fork to a new Staging branch':name==='Merge'?'Merge into another branch…':name==='Promote'?'Make the Production branch…':'Delete branch…'}</button>)}</div>}
 </div>;
}
function PipelineActions({command,onAction,enabled,cloneLocked,menu=false}:{command:string;onAction:(action:Action)=>void;enabled:Record<string,boolean>;cloneLocked:string;menu?:boolean}){
 const input=useRef<HTMLInputElement>(null),panel=useRef<HTMLDivElement>(null),[open,setOpen]=useState(false),[copyStatus,setCopyStatus]=useState('');
 useEffect(()=>{setCopyStatus('');setOpen(false);},[command]);
 useEffect(()=>{if(open){input.current?.focus();input.current?.select();}},[open]);
 useEffect(()=>{if(!open)return;const close=(e:MouseEvent|KeyboardEvent)=>{if(e instanceof KeyboardEvent?e.key==='Escape':!panel.current?.contains(e.target as Node))setOpen(false);};document.addEventListener('mousedown',close);document.addEventListener('keydown',close);return()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',close);};},[open]);
 async function copy(){try{await navigator.clipboard.writeText(command);setCopyStatus('Command copied');}catch{input.current?.focus();input.current?.select();setCopyStatus('Select and copy the command');}}
 return <div className="pb-branch-actions"><nav className="branch-tools" aria-label="Branch actions">
  {cloneLocked?<button type="button" className="pb-button clone-locked" disabled title={cloneLocked}><Icon name="Lock"/>Clone</button>
   :<div className="pb-clone" ref={panel}><button type="button" className="pb-button" aria-expanded={open} aria-controls="pb-clone-panel" onClick={()=>setOpen(!open)}><Icon name="Clone"/>Clone ▾</button>
    {open&&<div className="pb-clone-panel" id="pb-clone-panel" role="group" aria-label="Clone this branch"><strong>Clone this branch</strong><div className="clone-command-row"><input ref={input} readOnly aria-label="Git clone command" value={command}/><button type="button" className="clone-copy" aria-label="Copy Git clone command" title={copyStatus||'Copy command'} onClick={()=>void copy()}><Icon name={copyStatus==='Command copied'?'Check':'Copy'}/></button></div><span role="status" className="pb-copy-status">{copyStatus}</span></div>}</div>}
  {menu?<ActionsMenu onAction={onAction} enabled={enabled}/>:((enabled.Promote?['Fork','Merge','Promote','Delete']:['Fork','Merge','Delete']) as Action[]).map(name=><button key={name} type="button" className={'pb-button'+(name==='Delete'?' pb-danger':'')} disabled={!enabled[name]} title={enabled[name]?undefined:name+' is unavailable for this branch'} onClick={()=>onAction(name)}><Icon name={name}/>{label(name)}</button>)}
 </nav>{cloneLocked&&<p className="clone-locked-note">{cloneLocked}</p>}</div>;
}
