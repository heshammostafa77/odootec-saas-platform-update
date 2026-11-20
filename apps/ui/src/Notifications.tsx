import {useState} from 'react';
import {Icon} from './console/ui';
import {useRemote} from './useRemote';
import {projectHref} from './projects';
import {notificationsEndpoint, parseNotifications, unread, type Notice} from './notifications';

const seenKey = 'odootec.notifications.seen';
const readSeen = () => { try { return Number(localStorage.getItem(seenKey)) || 0; } catch { return 0; } };
const saveSeen = (value: number) => { try { localStorage.setItem(seenKey, String(value)); } catch { /* Private windows keep the count until reload. */ } };
const when = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'short'});

function Item({item, fresh}: {item: Notice; fresh: boolean}) {
  return <li className={'notice' + (fresh ? ' fresh' : '')}>
    <p className="notice-title"><strong>@{item.creator}</strong> created a new project</p>
    <dl className="notice-facts">
      <div><dt>Project</dt><dd><a href={projectHref(item.project)}>{item.project}</a>{item.deleting && ' (being deleted)'}</dd></div>
      <div><dt>Repository</dt><dd>{item.repositoryUrl ? <a href={item.repositoryUrl} target="_blank" rel="noopener noreferrer"><code>{item.repository}</code></a> : <code>{item.repository || 'unknown'}</code>}</dd></div>
      {item.createdAt && <div><dt>Created</dt><dd>{when.format(Date.parse(item.createdAt))}</dd></div>}
    </dl>
    {item.githubAccess === 'granted'
      ? <p className="notice-status ok"><Icon name="check"/>@{item.creator} has access to the repository on GitHub.</p>
      : <p className="notice-status warn">{item.githubAccess === 'missing' ? 'Needs GitHub access: @' + item.creator + ' cannot push code yet.' : 'GitHub access could not be checked.'}
          {item.accessUrl && <a href={item.accessUrl} target="_blank" rel="noopener noreferrer">Add @{item.creator} on GitHub<Icon name="external"/></a>}</p>}
  </li>;
}

export function Notifications() {
  const remote = useRemote(notificationsEndpoint, parseNotifications, 60000, false, '', true, 15000);
  const [seen, setSeen] = useState(readSeen);
  const items = remote.data ?? [];
  const fresh = new Set(unread(items, seen).map(item => item.id));
  const markRead = () => { const now = Date.now(); saveSeen(now); setSeen(now); };
  return <details className="site-menu notifications">
    <summary aria-label={fresh.size ? fresh.size + ' new notifications' : 'Notifications'}><Icon name="bell"/>{fresh.size > 0 && <span className="notice-count">{fresh.size > 9 ? '9+' : fresh.size}</span>}</summary>
    <div className="site-menu-panel notice-panel">
      <header><strong>Notifications</strong>{fresh.size > 0 && <button type="button" className="link" onClick={markRead}>Mark all as read</button>}</header>
      {remote.error && !remote.data && <p className="status error" role="alert">{remote.error}</p>}
      {remote.loading && !remote.data && <p className="status">Loading…</p>}
      {remote.data && (items.length ? <ul>{items.map(item => <Item key={item.id} item={item} fresh={fresh.has(item.id)}/>)}</ul>
        : <p className="notice-empty">No notifications yet. Projects created by project creators appear here, with a link to give them access on GitHub.</p>)}
    </div>
  </details>;
}
