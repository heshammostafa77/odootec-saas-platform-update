// Assets keep their immutable build prefix (default /ui-preview/); navigation follows the entry point.
export const uiBase:string=import.meta.env?.BASE_URL||'/ui-preview/';
export function isLiveUi(pathname=typeof location==='undefined'?uiBase:location.pathname){return ['/projects','/projects/','/infrastructure','/infrastructure/'].includes(pathname);}
export function projectsPath(){return isLiveUi()?'/projects':uiBase;}
