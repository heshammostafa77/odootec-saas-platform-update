// Build-time design variant. The live /projects build stays "classic"; separate preview
// releases are built with VITE_UI_DESIGN and their own base path:
// ui-pb (Pipeline Board, "pb"), ui-cc (Command Console, "cc"), ui-ss (Sidebar Studio, "ss"),
// ui-sd (Split Detail, "sd"), ui-lp (Launchpad, "lp"), ui-sh (shadcn/ui on Split Detail, "sh").
export type Design='classic'|'pb'|'cc'|'ss'|'sd'|'lp'|'sh';
export function parseDesign(value:unknown):Design{return value==='pb'||value==='cc'||value==='ss'||value==='sd'||value==='lp'||value==='sh'?value:'classic';}
export const design:Design=parseDesign(import.meta.env?.VITE_UI_DESIGN);
// Shared by every redesign: global header on project pages, project header, compact branch actions,
// Create project wizard, and hiding tabs this portal never offers.
export const redesign=design!=='classic';
export const pipeline=design==='pb';
export const commandConsole=design==='cc';
export const sidebarStudio=design==='ss';
// ui-sh (shadcn/ui) starts from the Split Detail layout and restyles one screen at a time; the
// other designs stay as they are so they remain a one-step rollback.
export const shadcn=design==='sh';
export const splitDetail=design==='sd'||shadcn;
export const launchpad=design==='lp';
// Create project as a step-by-step wizard (Sidebar Studio keeps one page, in a side sheet).
export const wizard=pipeline||commandConsole||splitDetail||launchpad;
if(typeof document!=='undefined')document.documentElement.dataset.design=shadcn?'sd':design;
if(typeof document!=='undefined'&&shadcn)document.documentElement.dataset.ui='shadcn';
