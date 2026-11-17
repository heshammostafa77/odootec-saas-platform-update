import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

// The Store admin and the portal share one OdooTec Console design system. These files are
// copied into both apps (each builds in its own Docker/Helm context) and must stay identical.
const shared = ['tokens.css', 'components.css', 'odootec-logo.png',
  'fonts/plus-jakarta-sans-latin-wght.woff2', 'fonts/cormorant-garamond-latin-600.woff2'];
const read = (app, file) => readFileSync(fileURLToPath(new URL(`../../${app}/src/console/${file}`, import.meta.url)));

test('portal and Store ship identical console tokens, components, fonts and logo', () => {
  for (const file of shared) assert.ok(read('ui', file).equals(read('store', file)), file + ' differs between apps/ui and apps/store');
});

test('console tokens carry the odootec.com brand colours and a dark theme', () => {
  const tokens = read('ui', 'tokens.css').toString();
  for (const colour of ['#9a036c', '#7a0356', '#ffedf9', '#e5f7f5']) assert.match(tokens, new RegExp(colour, 'i'));
  assert.match(tokens, /prefers-color-scheme: dark/);
  assert.doesNotMatch(tokens, /https?:\/\//, 'tokens must not load remote resources');
});
