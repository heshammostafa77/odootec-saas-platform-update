// Render the operation guides in this folder from HTML to A4 PDF with headless Chromium.
// Usage (from any folder that has the `playwright` package and its Chromium installed):
//   node docs/guides/render.mjs [guide.html ...]
// With no arguments every *-guide.html next to this script is rendered.
import { readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(process.cwd(), 'package.json'));
const { chromium } = require('playwright');

const inputs = process.argv.slice(2).length
  ? process.argv.slice(2).map(file => resolve(file))
  : readdirSync(here).filter(name => name.endsWith('-guide.html')).map(name => join(here, name));

const browser = await chromium.launch();
try {
  for (const input of inputs) {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(input).href, { waitUntil: 'load' });
    const title = await page.title();
    const output = input.replace(/\.html$/, '.pdf');
    await page.pdf({
      path: output, format: 'A4', printBackground: true, preferCSSPageSize: true,
      displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;font:8px Arial,sans-serif;color:#777;padding:0 15mm;display:flex;justify-content:space-between">
        <span>${title.replace(/[<&>]/g, '')}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
    });
    await page.close();
    console.log(`${basename(output)}  ${(statSync(output).size / 1048576).toFixed(2)} MiB`);
  }
} finally {
  await browser.close();
}
