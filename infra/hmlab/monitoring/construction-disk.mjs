import {createServer} from 'node:http';
import {request} from 'node:https';
import {readFileSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const exec = promisify(execFile);
const namespace = 'hmlab-projects';
const account = '/var/run/secrets/kubernetes.io/serviceaccount/';
const workerCa = readFileSync('/collector/kubelet-ca.pem');
const apiCa = readFileSync(account + 'ca.crt');
const workers = [['k8s-w01','10.0.0.52'], ['k8s-w02','10.0.0.53']];
const project = 'construction-saas-kit';
const localVolumes = [
  ['/database', project+'-db-1'],
  ['/backups', project+'-build-backups'],
];
function read(options) {
  return new Promise((resolve,reject)=>{
    const req=request({...options, signal:AbortSignal.timeout(4500),
      headers:{Authorization:'Bearer '+readFileSync(account+'token','utf8').trim()}}, async response=>{
      try {
        if(response.statusCode!==200) throw Error('HTTP '+response.statusCode+' from '+options.servername+' '+options.path.split('?')[0]);
        let body='';
        for await(const chunk of response){
          body+=chunk;
          if(body.length>4_000_000) throw Error('Metrics inventory exceeds its size limit');
        }
        resolve(JSON.parse(body));
      }catch(error){reject(error);}
    });
    req.on('error',reject);
    req.end();
  });
}
const sample=(metric,labels,bytes)=>metric+'{'+Object.entries(labels).map(([k,v])=>k+'='+JSON.stringify(v)).join(',')+'} '+bytes;
async function volumeSamples(){
  return Promise.all(localVolumes.map(async ([path,claim])=>{
    const {stdout}=await exec('du',['-skx',path],{timeout:4000,maxBuffer:1024});
    const bytes=Number(stdout.trim().split(/\s+/)[0])*1024;
    if(!Number.isSafeInteger(bytes)||bytes<0) throw Error('Invalid disk measurement');
    return sample('hmlab_project_local_disk_bytes',{claim},bytes);
  }));
}
async function scratchSamples(){
  const query=new URLSearchParams({labelSelector:'hmlab.io/project='+project+',hmlab.io/build=true',fieldSelector:'status.phase=Running',limit:'100'});
  const inventory=await read({hostname:'kubernetes.default.svc',servername:'kubernetes.default.svc',ca:apiCa,
    path:'/api/v1/namespaces/'+namespace+'/pods?'+query});
  if(inventory.metadata.continue) throw Error('Build inventory exceeds its limit');
  const pods=new Map(inventory.items.map(pod=>[pod.metadata.uid,pod]));
  const results=await Promise.allSettled(workers.map(async ([name,hostname])=>{
    if(!inventory.items.some(pod=>pod.spec.nodeName===name)) return [];
    const summary=await read({hostname,servername:name,port:10250,ca:workerCa,path:'/stats/summary'});
    return summary.pods.flatMap(({podRef,volume=[]})=>{
      const pod=pods.get(podRef.uid);
      const job=pod?.metadata.ownerReferences?.find(owner=>owner.kind==='Job')?.name;
      if(podRef.namespace!==namespace||pod?.spec.nodeName!==name||!/^build-[a-f0-9]{32}-(check|backup|upgrade|restore)$/.test(job??'')) return [];
      const disk=pod.spec.volumes.filter(v=>v.emptyDir&&!v.emptyDir.medium);
      const values=disk.map(v=>volume.find(s=>s.name===v.name&&!s.pvcRef&&Date.now()-Date.parse(s.time)<180000)?.usedBytes);
      return values.length&&values.every(v=>Number.isSafeInteger(v)&&v>=0)
        ? [sample('hmlab_build_scratch_disk_bytes',{build_job:job,build_pod:podRef.name},values.reduce((a,b)=>a+b,0))]
        : [];
    });
  }));
  return results.flatMap(result=>{
    if(result.status==='fulfilled') return result.value;
    console.error(result.reason.message);
    return [];
  });
}
let metrics,updated=0;
async function refresh(){
  const results=await Promise.allSettled([volumeSamples(),scratchSamples()]);
  if(results[0].status==='fulfilled'){
    metrics=results.flatMap(result=>result.status==='fulfilled'?result.value:[]).join('\n')+'\n';
    updated=Date.now();
  }
  for(const result of results) if(result.status==='rejected') console.error(result.reason.message);
  setTimeout(refresh,12000);
}
void refresh();
createServer((req,res)=>{
  if(req.url!=='/metrics') return res.writeHead(404).end();
  if(Date.now()-updated>45000) return res.writeHead(503).end();
  res.writeHead(200,{'Content-Type':'text/plain; version=0.0.4'}).end(metrics);
}).listen(9105,'0.0.0.0');
