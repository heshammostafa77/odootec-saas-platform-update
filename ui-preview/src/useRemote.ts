import {useCallback,useEffect,useRef,useState} from 'react';
import {readJson} from './create-project';

// Keep previous data while refreshing, but never show another branch's response.
export function useRemote<T>(url:string,parse:(value:unknown)=>T,interval:number,demo:boolean,revalidateKey='',enabled=true,timeoutMs=0){
 const [state,setState]=useState<{key:string;data?:T;error:string;loading:boolean}>({key:url,error:'',loading:true});
 const generation=useRef(0),active=useRef<AbortController|null>(null);
 const refresh=useCallback(async()=>{
  if(!enabled||active.current)return;
  const controller=new AbortController(),id=generation.current;active.current=controller;
  setState(old=>old.key===url?{...old,loading:true}:{key:url,error:'',loading:true});
  try{
   let value:unknown;
   if(import.meta.env.DEV&&demo)value=await (await import('./demo-workspace')).demoWorkspace(url);
   else value=await readJson(await fetch(url,{credentials:'same-origin',cache:'no-store',signal:timeoutMs?AbortSignal.any([controller.signal,AbortSignal.timeout(timeoutMs)]):controller.signal,headers:{Accept:'application/json'}}));
   const data=parse(value);if(!controller.signal.aborted&&generation.current===id)setState({key:url,data,error:'',loading:false});
  }catch(e){if(!controller.signal.aborted&&generation.current===id)setState(old=>({...old,key:url,error:e instanceof Error?e.message:'Could not refresh this view.',loading:false}));}
  finally{if(active.current===controller)active.current=null;}
 },[url,parse,demo,enabled,timeoutMs]);
 useEffect(()=>{generation.current++;active.current?.abort();active.current=null;if(!enabled)return;void refresh();const timer=interval?setInterval(()=>{if(!document.hidden)void refresh();},interval):undefined;const focus=()=>{if(interval)void refresh();};window.addEventListener('focus',focus);return()=>{generation.current++;active.current?.abort();active.current=null;if(timer)clearInterval(timer);window.removeEventListener('focus',focus);};},[refresh,interval,revalidateKey]);
 return {...(state.key===url?state:{key:url,error:'',loading:true}),refresh};
}
