// Build-time design variant. The live /projects build stays "classic"; separate preview
// releases (ui-pb, later ui-cc / ui-ss) are built with VITE_UI_DESIGN and their own base path.
export type Design='classic'|'pb';
export function parseDesign(value:unknown):Design{return value==='pb'?'pb':'classic';}
export const design:Design=parseDesign(import.meta.env?.VITE_UI_DESIGN);
export const pipeline=design==='pb';
if(typeof document!=='undefined')document.documentElement.dataset.design=design;
