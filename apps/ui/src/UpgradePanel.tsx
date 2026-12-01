import type {Project} from './projects';
import {useRemote} from './useRemote';
import {parseUpgrade,upgradeCommand} from './upgrade-data';

// Upgrade tab (Production Branch Settings): what is ready before Production moves to a newer Odoo version with Odoo's own
// upgrade service. Read-only: the portal does not send data to Odoo and changes nothing here.
export function UpgradePanel({project,demo}:{project:Project;demo:boolean}){
 const remote=useRemote('/api/project-upgrade?'+new URLSearchParams({project:project.name}),parseUpgrade,60000,demo),data=remote.data;
 if(!data)return <p role="status">{remote.error||'Checking upgrade readiness…'}</p>;
 if(!data.eligible)return <p>{data.reason}</p>;
 const date=(iso:string)=>new Date(iso).toLocaleString();
 return <div className="upgrade-panel">
  <p>Production runs Odoo <strong>{data.current.version} {data.current.edition}</strong>. Moving it to a newer version uses Odoo's own upgrade service (upgrade.odoo.com). Production's database is not changed by this page.</p>
  {data.communityNote&&<p className="settings-hint">Odoo's documentation describes the upgrade service for Enterprise databases and does not mention Community. Check that your Odoo account can upgrade this database before relying on it.</p>}
  <p className="settings-hint">The database dump goes to Odoo's platform under their privacy policy. Only the person who submits the request can download the result, and a production upgrade cannot be reverted by Odoo.</p>
  {data.targets.map(t=><section key={t.id} aria-label={'Upgrade to Odoo '+t.version}>
   <h4>To Odoo {t.version}</h4>
   <ol className="upgrade-steps">
    <li>{t.branches.length?<>Code ready on a Development branch set to Odoo {t.version}: {t.branches.map(b=><span key={b.branch}><code>{b.branch}</code> {b.checksPassed?'checks passed on its latest commit':'checks have not passed on its latest commit'}; </span>)}</>:<>No Development branch uses Odoo {t.version} yet. Set one in its Branch Settings (Odoo version), update your modules for {t.version} and let its checks pass. Odoo cannot upgrade a database whose custom modules do not exist for the target version.</>}</li>
    <li>{data.backup?<>Latest completed Production backup: {date(data.backup.createdAt)} ({data.backup.ageHours} hours ago, {data.backup.type||'backup'}). Create a fresh one in Backups just before you send the database.</>:<>No completed Production backup yet. Create one in Backups.</>}</li>
    <li>Test upgrade: submit a dump of that backup to Odoo with your own Odoo account (<code>{upgradeCommand('test',t.version)}</code>, or the form at upgrade.odoo.com). Odoo emails the link to the upgraded database. Test it on a Staging or Development copy first.</li>
    <li>Production upgrade: Odoo expects it within 3 days of a successful test, and Production is unavailable while it runs. The cutover inside this portal is not built yet; ask the platform administrator.</li>
   </ol>
  </section>)}
 </div>;
}
