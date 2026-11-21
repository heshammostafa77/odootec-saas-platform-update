// Build-time design variant. The live /projects build stays "classic"; separate preview
// releases are built with VITE_UI_DESIGN and their own base path:
// ui-pb (Pipeline Board, "pb"), ui-cc (Command Console, "cc"), ui-ss (Sidebar Studio, "ss").
export type Design='classic'|'pb'|'cc'|'ss';
export function parseDesign(value:unknown):Design{return value==='pb'||value==='cc'||value==='ss'?value:'classic';}
export const design:Design=parseDesign(import.meta.env?.VITE_UI_DESIGN);
// Shared by every redesign: global header on project pages, project header, compact branch actions,
// Create project wizard, and hiding tabs this portal never offers.
export const redesign=design!=='classic';
export const pipeline=design==='pb';
export const commandConsole=design==='cc';
export const sidebarStudio=design==='ss';
// Create project as a step-by-step wizard (Sidebar Studio keeps one page, in a side sheet).
export const wizard=pipeline||commandConsole;
if(typeof document!=='undefined')document.documentElement.dataset.design=design;
