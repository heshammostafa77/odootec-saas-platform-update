// Synthetic sample data, same shape as the portal's project catalogue. Not real customers.
export type Lang = 'en' | 'ar';
export type State = 'ready' | 'building' | 'pending' | 'suspended' | 'none';
export type Row = {name: string; repo: string; odoo: string; prd: State; stg: State; note: Record<Lang, string>; trial?: boolean; warn?: boolean};

export const rows: Row[] = [
  {name: 'example-enterprise', repo: 'example/enterprise', odoo: 'Odoo 20.0 Enterprise', prd: 'ready', stg: 'building', note: {en: '[IMP] Example addon change 5', ar: '[IMP] تعديل الإضافة رقم 5'}},
  {name: 'example-addons', repo: 'example/addons', odoo: 'Odoo 19.0 Enterprise', prd: 'pending', stg: 'none', note: {en: 'No deployment yet', ar: 'لا يوجد نشر بعد'}},
  {name: 'example-expired', repo: 'example/expired', odoo: 'Odoo 18.0 Enterprise', prd: 'suspended', stg: 'none', note: {en: 'No deployment yet', ar: 'لا يوجد نشر بعد'}},
  {name: 'example-community', repo: 'example/community', odoo: 'Odoo 20.0 Community', prd: 'ready', stg: 'none', note: {en: 'No deployment yet', ar: 'لا يوجد نشر بعد'}, trial: true, warn: true},
];

export const t = {
  en: {
    dir: 'ltr' as const, platform: 'PLATFORM', nav: ['Projects', 'Infrastructure', 'Platform setup', 'Settings'],
    title: 'Projects', sub: 'Your environments, staging branches and latest deployments.',
    newProject: 'New project', search: 'Search projects or staging branches', refresh: 'Refresh',
    stats: ['Projects', 'Ready', 'Deploying', 'Need attention'],
    cols: ['Project', 'Production', 'Staging', 'Latest change', ''],
    state: {ready: 'Ready', building: 'Building', pending: 'Pending', suspended: 'Suspended', none: 'None'} as Record<State, string>,
    github: 'GitHub', open: 'Open', trial: 'Trial', createdBy: 'Created by',
    warn: 'GitHub disconnected. example-user must reconnect GitHub from Projects.',
    capacity: 'Cluster capacity', capSub: 'Booked is what pods reserve; used is the live working set.',
    mem: 'Memory booked', cpu: 'CPU booked', disk: 'Disk used', fit: 'Fit now', fitSub: 'more production environments',
    footer: 'Updates every 15 seconds.', sample: 'Sample data. Design prototype, not connected to the portal.',
    greet: 'preview-user',
  },
  ar: {
    dir: 'rtl' as const, platform: 'المنصة', nav: ['المشاريع', 'البنية التحتية', 'إعداد المنصة', 'الإعدادات'],
    title: 'المشاريع', sub: 'بيئاتك وفروع الاختبار وآخر عمليات النشر.',
    newProject: 'مشروع جديد', search: 'ابحث في المشاريع أو فروع الاختبار', refresh: 'تحديث',
    stats: ['المشاريع', 'جاهز', 'قيد النشر', 'يحتاج انتباهًا'],
    cols: ['المشروع', 'الإنتاج', 'الاختبار', 'آخر تغيير', ''],
    state: {ready: 'جاهز', building: 'قيد البناء', pending: 'معلّق', suspended: 'موقوف', none: 'لا يوجد'} as Record<State, string>,
    github: 'جيت هب', open: 'فتح', trial: 'تجريبي', createdBy: 'أنشأه',
    warn: 'تم فصل GitHub. يجب على example-user إعادة ربط GitHub من صفحة المشاريع.',
    capacity: 'سعة المجموعة', capSub: 'المحجوز هو ما تحجزه الحاويات، والمستخدم هو الاستهلاك الفعلي.',
    mem: 'الذاكرة المحجوزة', cpu: 'المعالج المحجوز', disk: 'القرص المستخدم', fit: 'يمكن إضافة', fitSub: 'بيئة إنتاج أخرى',
    footer: 'يتم التحديث كل 15 ثانية.', sample: 'بيانات تجريبية. نموذج تصميم غير متصل بالبوابة.',
    greet: 'preview-user',
  },
};
export const cap = {mem: 63, cpu: 17, disk: 34, fit: 22};
export const counts = {total: 4, ready: 2, building: 1, attention: 2};
const q = new URLSearchParams(location.search);
export const lang: Lang = q.get('lang') === 'ar' ? 'ar' : 'en';
export const dark = q.get('theme') === 'dark';
