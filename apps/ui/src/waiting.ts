import {useEffect,useState} from 'react';
// True once an action has been running for two seconds: it is probably waiting for its turn.
export function useSlow(busy:boolean,after=2000){
  const [slow,setSlow]=useState(false);
  useEffect(()=>{setSlow(false);if(!busy)return;const timer=setTimeout(()=>setSlow(true),after);return()=>clearTimeout(timer);},[busy,after]);
  return slow;
}
// The server queues an action behind others on the same project or environment, for up to a minute.
export const waitingMessage=(slow:boolean,waitingFor:string,message:string)=>
  slow?(waitingFor?'Waiting for its turn: '+waitingFor+'…':'Still working; it may be waiting for another change on this project…'):message;
