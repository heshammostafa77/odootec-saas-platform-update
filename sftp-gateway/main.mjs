import {readFileSync} from 'node:fs';
import {gateway} from './server.mjs';

const service=gateway({
  root:'/staging', hostKey:readFileSync('/host-key/ssh_host_ed25519_key'),
  tls:{key:readFileSync('/tls/tls.key'),cert:readFileSync('/tls/tls.crt'),minVersion:'TLSv1.2'},
  token:process.env.GATEWAY_TOKEN,requireClientIPs:process.env.REQUIRE_CLIENT_IPS==='true',capacityBytes:Number(process.env.STAGING_CAPACITY_BYTES)
});
service.ssh.listen(2222,'0.0.0.0');
service.api.listen(9443,'0.0.0.0');
process.once('SIGTERM',()=>service.close());
