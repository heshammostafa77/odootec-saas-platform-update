import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

const account = '/var/run/secrets/kubernetes.io/serviceaccount/';
const dataPath = '/var/lib/postgresql/data';
const refreshMs = 5 * 60_000;

export function measurePostgresVolume(namespace, podName) {
  const WebSocket = createRequire(import.meta.url)('/terminal/ws.cjs').WebSocket;
  const query = new URLSearchParams({container:'postgres', stdout:'true', stderr:'true'});
  for (const arg of ['timeout', '5', 'du', '-skx', '--', dataPath]) query.append('command', arg);
  const path = '/api/v1/namespaces/' + encodeURIComponent(namespace) +
    '/pods/' + encodeURIComponent(podName) + '/exec?' + query;
  return new Promise(resolve => {
    const socket = new WebSocket('wss://kubernetes.default.svc' + path, 'v5.channel.k8s.io', {
      headers: {Authorization:'Bearer ' + readFileSync(account + 'token', 'utf8').trim()},
      ca: readFileSync(account + 'ca.crt'), handshakeTimeout:3000, maxPayload:4096
    });
    let output = '', succeeded = false;
    const timer = setTimeout(() => socket.terminate(), 7000);
    socket.on('error', () => socket.terminate());
    socket.on('message', frame => {
      if (frame[0] === 1) output += frame.subarray(1).toString();
      if (frame[0] === 3) {
        try { succeeded = JSON.parse(frame.subarray(1)).status === 'Success'; }
        catch { socket.terminate(); }
      }
      if (output.length > 1024) socket.terminate();
    });
    socket.on('close', () => {
      clearTimeout(timer);
      const match = /^(\d+)\s+\/var\/lib\/postgresql\/data\s*$/.exec(output);
      const bytes = match ? Number(match[1]) * 1024 : NaN;
      resolve(succeeded && Number.isSafeInteger(bytes) ? bytes : null);
    });
  });
}

function mountsClaim(pod, claimName, clusterName) {
  if (!pod.metadata.ownerReferences?.some(owner =>
    owner.apiVersion === 'postgresql.cnpg.io/v1' && owner.kind === 'Cluster' &&
    owner.controller && owner.name === clusterName)) return false;
  if (!pod.status.containerStatuses?.some(container => container.name === 'postgres' && container.ready)) return false;
  const postgres = pod.spec.containers.find(container => container.name === 'postgres');
  const mount = postgres?.volumeMounts?.find(mount => mount.mountPath === dataPath);
  return mount && !mount.subPath && !mount.subPathExpr && pod.spec.volumes?.some(volume =>
    volume.name === mount.name && volume.persistentVolumeClaim?.claimName === claimName);
}

export function localPostgresDiskUsage(measure = measurePostgresVolume) {
  const samples = new Map();
  let pending;
  return (namespace, volumes) => {
    const active = new Set();
    const queue = [];
    const result = new Map();
    const now = Date.now();
    for (const {claim, pods, cluster} of volumes) {
      if (claim.spec?.storageClassName !== 'hmlab-project-local' ||
        !claim.metadata.uid || !claim.spec.volumeName) continue;
      const pod = pods.find(pod => pod.metadata.uid && mountsClaim(pod, claim.metadata.name, cluster));
      if (!pod) continue;
      const key = [namespace, claim.metadata.uid, claim.spec.volumeName, pod.metadata.uid].join('/');
      active.add(key);
      const sample = samples.get(key);
      if (sample?.bytes != null && now - sample.at < 2 * refreshMs) result.set(claim.metadata.name, sample.bytes);
      if (!sample || now - sample.at >= refreshMs) queue.push({key, name:pod.metadata.name});
    }
    for (const key of samples.keys()) if (!active.has(key)) samples.delete(key);
    if (!pending && queue.length) {
      const collect = async () => {
        for (const {key, name} of queue) {
          try { samples.set(key, {bytes:await measure(namespace, name), at:Date.now()}); }
          catch { samples.set(key, {bytes:null, at:Date.now()}); }
        }
      };
      pending = collect().finally(() => { pending = null; });
    }
    return result;
  };
}
