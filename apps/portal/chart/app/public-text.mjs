// Text shown to project members (errors, build and import messages, build logs) never carries internal
// addresses or Kubernetes details. Private IPs, in-cluster service names and Kubernetes API paths become
// "[internal address]"; known internal errors become plain wording with a reference the owner can find
// in the portal log.
const PRIVATE_URL = /\bhttps?:\/\/(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|[a-z0-9.-]+\.svc(?:\.cluster\.local)?)(?::\d{1,5})?[^\s"'<>)\]]*/gi;
const PRIVATE_IP = /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})(?::\d{1,5})?\b/g;
const SERVICE = /\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)*\.svc(?:\.cluster\.local)?(?::\d{1,5})?\b/gi;
const API_PATH = /\/apis?\/[A-Za-z0-9._/-]*(?:namespaces|nodes|persistentvolumes)\/[A-Za-z0-9._/?=&%-]*/g;

export function publicText(text) {
  return String(text ?? '').replace(PRIVATE_URL, '[internal address]').replace(SERVICE, '[internal address]')
    .replace(PRIVATE_IP, '[internal address]').replace(API_PATH, '[internal path]');
}

// Plain wording for errors that come from the platform's own plumbing; null for anything else.
export function internalError(message) {
  const text = String(message ?? '');
  const step = /\b(Backup|Import|Build)\b/.exec(text)?.[1]?.toLowerCase();
  const code = /\((\d{3})\)|HTTP (\d{3})/.exec(text);
  const coded = code ? ' (code ' + (code[1] || code[2]) + ')' : '';
  if (/Kubernetes API timed out|ETIMEDOUT|ECONNRESET|socket hang up/i.test(text)) return 'The platform did not answer in time.';
  if (/Kubernetes|\/apis?\/|exceeded the bounded size limit/.test(text))
    return (step ? 'The ' + step + ' service' : 'The platform') + ' could not complete this step' + coded + '.';
  if (/^GitHub request failed \((\d{3})\)/.test(text)) return 'GitHub did not accept the request' + coded + '.';
  return null;
}

// A stored status message (builds, imports) as users see it: known internal wording becomes plain wording, and
// addresses are removed. Older records may still hold messages written before the plain wording existed.
export const publicMessage = message => internalError(message) || publicText(message);

// The message a user sees for a failed request; `reference` ties it to the full error in the portal log.
export function publicError(message, reference) {
  const plain = internalError(message);
  return plain ? plain + ' Try again; if it keeps happening, contact support (reference ' + reference + ').' : publicText(message);
}
