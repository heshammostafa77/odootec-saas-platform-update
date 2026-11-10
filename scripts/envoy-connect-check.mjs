// Run only inside the existing HMLAB portal; pipe ephemeral HTML privately.
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
const config=JSON.parse(readFileSync('/app/github.json'));
if(process.env.NAMESPACE!=='hmlab-platform'||config.origin!=='https://portal.cloud.odootec.com')throw Error('Unexpected portal');
const [project,branch]=process.argv.slice(2);
if(!['hmlab-ee18-verify','hmlab-ee19-verify','hmlab-ee20-verify','hmlab-project-test','shada-custom-addons'].includes(project)||!branch||branch.length>200)throw Error('Explicit existing HMLAB target required');
const v=Buffer.from(JSON.stringify({login:config.owner,exp:Date.now()+60000})).toString('base64url');
const session=v+'.'+createHmac('sha256',process.env.SETUP_PASSWORD).update(v).digest('base64url');
const r=await fetch('http://127.0.0.1:8080/github/connect?project='+encodeURIComponent(project)+(['PRD','main'].includes(branch)?'':'&environment='+encodeURIComponent(branch)),{headers:{Cookie:'hmlab_session='+session},redirect:'manual'});
if(r.status!==200)throw Error('Portal Connect failed: '+r.status);
process.stdout.write(await r.text());
