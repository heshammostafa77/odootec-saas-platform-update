// Build-time design variant. The live /projects build stays "classic"; separate preview
// releases are built with VITE_UI_DESIGN and their own base path:
// ui-pb (Pipeline Board, "pb"), ui-cc (Command Console, "cc"), later ui-ss.
export type Design='classic'|'pb'|'cc';
export function parseDesign(value:unknown):Design{return value==='pb'||value==='cc'?value:'classic';}
export const design:Design=parseDesign(import.meta.env?.VITE_UI_DESIGN);
// Shared by every redesign: global header on project pages, project header, compact branch actions,
// Create project wizard, and hiding tabs this portal never offers.
export const redesign=design!=='classic';
export const pipeline=design==='pb';
export const commandConsole=design==='cc';
if(typeof document!=='undefined')document.documentElement.dataset.design=design;
