// Local-only Proxmox monitor fixture (dev demo mode). Shapes follow proxmox-monitor.mjs; values are modelled on
// hmlab2 readings from 2026-11-27 with synthetic history and replaced serial numbers.
const wave=(i:number,base:number,amp:number,period=37)=>base+amp*Math.sin(i/period*2*Math.PI)+amp*0.35*Math.sin(i*1.7);
export function demoProxmox(hours:number){
 const end=Math.floor(Date.now()/1000),start=end-hours*3600,step=Math.max(30,Math.ceil(hours*3600/240));
 const times=Array.from({length:240},(_,i)=>start+(i+1)*step).filter(t=>t<=end);
 const line=(name:string,f:(i:number)=>number)=>({name,points:times.map((t,i)=>[t,Math.round(f(i)*100)/100])});
 const flat=(name:string,value:number)=>line(name,()=>value);
 const nvme=[['nvme0',33],['nvme1',35],['nvme2',36],['nvme3',38],['nvme4',35]] as const;
 const panel=(title:string,unit:string,series:unknown[])=>({title,unit,type:'timeseries',error:false,series});
 const now=(name:string,value:number)=>({name,points:[[end,value]]});
 const drive=(device:string,model:string,firmware:string,extra:Record<string,unknown>)=>({device,model,serial:'DEMO-'+device.toUpperCase(),firmware,status:'healthy',reasons:[],
  temperature:nvme.find(([d])=>d===device)![1],high:82,critical:85,smartPassed:true,criticalWarning:0,percentageUsed:0,mediaErrors:0,errorLogEntries:0,
  unsafeShutdowns:67,powerOnHours:14787,dataRead:11360337920000,capacity:2000398934016,...extra});
 const firmware={level:'warning',text:'Firmware 3B2QGXA7 has a known fault that uses up spare blocks; update to 5B2QGXA7 or later.'};
 return {start,end,panels:[{title:'Proxmox metrics',type:'row'},
  panel('CPU package temperatures','celsius',[line('Package id 0',i=>wave(i,68,5)),line('Package id 1',i=>wave(i+9,70,5)),flat('Package id 0 · High',85),flat('Package id 1 · High',85),flat('Package id 0 · Critical',95),flat('Package id 1 · Critical',95)]),
  panel('Fan speeds','rpm',[line('CPU0 Fan',i=>wave(i,900,120)),line('CPU1 Fan',i=>wave(i+5,860,140)),flat('Front Chassis Fan0',539),line('Rear Chassis Fan0',i=>wave(i,990,40))]),
  panel('Host load','load',[line('1 minute',i=>Math.max(0.5,wave(i,3,2,23))),line('5 minute',i=>Math.max(0.5,wave(i,3.4,1.4,29))),line('15 minute',i=>wave(i,3.8,0.9,41))]),
  panel('CPU utilization','percent',[line('Busy',i=>Math.max(2,wave(i,5,3,31)))]),
  panel('NVMe temperatures','celsius',nvme.map(([name,base],k)=>line(name,i=>wave(i+k*4,base,1.6,33)))),
  panel('Disk throughput','Bps',[line('nvme1n1 · Read',i=>Math.max(0,wave(i,4e6,3e6,19))),line('nvme1n1 · Write',i=>Math.max(0,wave(i+3,9e6,6e6,17)))]),
  panel('Memory used','bytes',[line('Used',i=>wave(i,1.9e11,4e9,60)),flat('Total',2.82e11)]),
  panel('Network throughput','Bps',[line('vmbr0 · Receive',i=>Math.max(0,wave(i,2e6,1.5e6,21))),line('vmbr0 · Transmit',i=>Math.max(0,wave(i,1.2e6,1e6,25)))]),
  panel('CPU core temperatures','celsius',[line('CPU 0 · Core 0',i=>wave(i,62,5)),line('CPU 1 · Core 0',i=>wave(i+4,64,5))])],
  current:{temperatures:[now('Package id 0',67),now('Package id 1',69)],high:[now('Package id 0',85),now('Package id 1',85)],critical:[now('Package id 0',95),now('Package id 1',95)],
   fans:[now('CPU0 Fan',912),now('CPU1 Fan',854),now('Front Chassis Fan0',539),now('Rear Chassis Fan0',994)],
   nvme:{temperatures:nvme.map(([d,v])=>now(d,v)),high:nvme.map(([d])=>now(d,d==='nvme0'?83:82)),critical:nvme.map(([d])=>now(d,85))},error:false},
  alerts:{error:false,firing:[{name:'HMLABNvmeSpareDropped',severity:'warning',text:'Samsung SSD 980 PRO 2TB serial DEMO-NVME3: available spare fell in the last 24 hours.'}]},
  health:{collectedAt:end-120,stale:false,error:false,poolsError:false,drives:[
   drive('nvme0','PM981a NVMe Samsung 512GB','15305129',{high:83,availableSpare:100,spareThreshold:50,percentageUsed:5,errorLogEntries:608,unsafeShutdowns:938,powerOnHours:9041,dataWritten:32598611456000,dataRead:21884303872000,capacity:512110190592}),
   drive('nvme1','Samsung SSD 980 PRO 2TB','3B2QGXA7',{status:'warning',availableSpare:81,spareThreshold:10,mediaErrors:18,errorLogEntries:18,dataWritten:4671479808000,
    reasons:[{level:'warning',text:'18 media and data integrity errors recorded.'},firmware]}),
   drive('nvme2','Samsung SSD 980 PRO 2TB','3B2QGXA7',{status:'warning',availableSpare:82,spareThreshold:10,dataWritten:4565791744000,reasons:[firmware]}),
   drive('nvme3','Samsung SSD 980 PRO 2TB','3B2QGXA7',{status:'warning',availableSpare:52,spareThreshold:10,percentageUsed:1,mediaErrors:76,errorLogEntries:76,unsafeShutdowns:68,powerOnHours:14786,dataWritten:13149492736000,
    reasons:[{level:'warning',text:'Available spare is down to 52% (threshold 10%).'},{level:'warning',text:'76 media and data integrity errors recorded.'},firmware]}),
   drive('nvme4','Samsung SSD 980 PRO 2TB','3B2QGXA7',{status:'warning',availableSpare:89,spareThreshold:10,dataWritten:5200975360000,reasons:[firmware]})],
  pools:[{name:'nvme-fast',state:'ONLINE',layout:'stripe',redundant:false,devices:4,readErrors:0,writeErrors:0,checksumErrors:0,dataErrors:0,size:7971459301376,allocated:80860950528,
   lastScrub:null,scrubErrors:null,scrubRunning:false,created:end-3600,status:'warning',reasons:[{level:'warning',text:'No redundancy: losing any one drive loses the whole pool.'}]}]}};
}
