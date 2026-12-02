import {statusLabel,type Reason,type Status} from './disk-health';

// Icon plus label, so status never depends on colour alone.
const statusTone:Record<Status,string>={healthy:'infra-good',warning:'infra-warn',failing:'infra-bad',unknown:''};
export const statusIcon:Record<Status,string>={healthy:'✓',warning:'!',failing:'✕',unknown:'?'};
export function StatusBadge({status,label}:{status:Status;label?:string}) {
 return <span className={'infra-badge disk-status '+statusTone[status]}><span aria-hidden="true">{statusIcon[status]}</span> {label ?? statusLabel[status]}</span>;
}
export function Reasons({reasons}:{reasons:Reason[]}) {
 return reasons.length?<ul className="disk-reasons">{reasons.map(reason=><li key={reason.text} data-level={reason.level}>
  <span aria-hidden="true">{statusIcon[reason.level]}</span><span className="sr-only">{statusLabel[reason.level]}: </span>{reason.text}</li>)}</ul>:null;
}
