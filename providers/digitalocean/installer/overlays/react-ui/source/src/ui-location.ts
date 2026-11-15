// Assets keep their immutable /ui-preview/ prefix; navigation follows the entry point.
export function isLiveUi(pathname=typeof location==='undefined'?'/ui-preview/':location.pathname){return ['/projects','/projects/','/infrastructure','/infrastructure/'].includes(pathname);}
export function projectsPath(){return isLiveUi()?'/projects':'/ui-preview/';}
