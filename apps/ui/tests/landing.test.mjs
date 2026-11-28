import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// The signed-out landing page is public marketing copy. Its security claims must match the customer
// Infrastructure Security Overview v1.3, and it must never reveal internal infrastructure details.
const source = readFileSync(new URL('../src/Landing.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/landing.css', import.meta.url), 'utf8');
const visible = source.replace(/^\s*\/\/.*$/gm, '').replace(/ d="[^"]*"/g, '');

test('the header menu lists Features, How it works, Security and FAQ, each with a matching section', () => {
  const nav = source.match(/<nav aria-label="Sections">(.*?)<\/nav>/)[1];
  const links = [...nav.matchAll(/href="#([a-z]+)">([^<]+)</g)].map(m => [m[1], m[2]]);
  assert.deepEqual(links, [['features', 'Features'], ['how', 'How it works'], ['security', 'Security'], ['faq', 'FAQ']]);
  for (const [id] of links) assert.match(source, new RegExp('<section id="' + id + '"'));
});

test('the menu stays reachable at phone width instead of being hidden', () => {
  const phone = css.slice(css.indexOf('@media (max-width: 760px)'));
  assert.doesNotMatch(phone, /\.landing-top nav[^{]*\{[^}]*display:\s*none/);
});

test('the Security section has a heading, the shared-responsibility split and a request for the full overview', () => {
  assert.match(source, /aria-labelledby="security-title"/);
  assert.match(source, /<h2 id="security-title">/);
  assert.match(source, /OdooTec takes care of/);
  assert.match(source, /You manage/);
  assert.match(source, /Infrastructure Security Overview \(PDF\)/);
  assert.match(source, /Two-factor authentication for your Odoo users/);
});

test('roadmap items are presented as planned only', () => {
  const planned = source.match(/const planned = '([^']+)'/)[1];
  assert.match(planned, /^Planned/);
  for (const item of [/encryption at rest/i, /control plane/i, /per-address/i]) {
    assert.match(planned, item);
    const elsewhere = visible.replace(planned, '');
    assert.doesNotMatch(elsewhere, item, 'only the planned note may mention ' + item);
  }
  // Sign-in protection is the per-environment cap plus Odoo's own per-address lockout (report 4.4).
  assert.match(source, /Odoo blocks an address for 60 seconds after 5 failed sign-ins, and each environment caps sign-in attempts/);
});

test('statements that report v1.3 does not make are absent', () => {
  for (const claim of [/independent/i, /penetration/i, /certified|ISO 27001|SOC ?2/i, /encrypted at rest/i, /every branch is a live environment/i, /backed up every night/i])
    assert.doesNotMatch(visible, claim);
});

test('no internal infrastructure details are published', () => {
  for (const word of [/hmlab/i, /proxmox/i, /k8s-/i, /namespace/i, /kubernetes/i, /calico|envoy|cloudnativepg|cnpg|trivy|gitleaks|minio/i,
    /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/, /\bv?1\.\d{2}\b/, /secret[A-Z-]|\.svc\b/, /digitalocean/i])
    assert.doesNotMatch(visible, word);
});
