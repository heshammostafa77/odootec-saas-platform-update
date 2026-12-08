// The page to open after sign-in: the one asked for before it (?next=, QA report D-02), when it is
// one of this portal's own pages that the account may open; otherwise the account's home page.
export function afterSignIn(admin, search = location.search) {
  const home = admin ? '/admin' : '/';
  const next = new URLSearchParams(search).get('next');
  if (!next || !/^\/[a-z0-9/-]*$/i.test(next) || next.startsWith('//')) return home;
  if (admin ? !(next.startsWith('/admin') || next === '/profile') : next.startsWith('/admin')) return home;
  return next;
}
