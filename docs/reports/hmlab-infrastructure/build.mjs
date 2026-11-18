#!/usr/bin/env node
// Renders the *.dot diagrams to SVG and prints report.html to ../hmlab-infrastructure.pdf.
//
// The tools are not project dependencies. Install them once into any folder outside Git:
//   npm install --prefix ~/.cache/hmlab-report @viz-js/viz@3.11.0 playwright-core@1.49.1
//   npx --prefix ~/.cache/hmlab-report playwright-core install chromium   # if no Chromium is cached
//   (or point CHROMIUM_PATH at an existing Chromium/Chrome binary), then run:
//   REPORT_TOOLS=~/.cache/hmlab-report node docs/reports/hmlab-infrastructure/build.mjs
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const tools = process.env.REPORT_TOOLS;
if (!tools) throw Error('Set REPORT_TOOLS to the folder holding @viz-js/viz and playwright-core.');
const require = createRequire(join(resolve(tools), 'package.json'));
const vizModule = await import(pathToFileURL(require.resolve('@viz-js/viz')).href);
const instance = vizModule.instance ?? vizModule.default.instance;
const { chromium } = require('playwright-core');

const viz = await instance();
for (const file of readdirSync(here).filter(name => name.endsWith('.dot')).sort()) {
  const svg = viz.renderString(readFileSync(join(here, file), 'utf8'), { format: 'svg', engine: 'dot' });
  writeFileSync(join(here, file.replace(/\.dot$/, '.svg')), svg);
  console.log('rendered', file);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage();
await page.goto(pathToFileURL(join(here, 'report.html')).href, { waitUntil: 'load' });
const pdf = join(here, '..', 'hmlab-infrastructure.pdf');
await page.pdf({ path: pdf, format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true,
  displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: '<div style="font:8px Helvetica,Arial,sans-serif;color:#7b8794;width:100%;padding:0 12mm;display:flex;justify-content:space-between">' +
    '<span>HMLAB infrastructure report · OdooTec SaaS platform</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
  margin: { top: '10mm', bottom: '12mm', left: '10mm', right: '10mm' } });
await browser.close();
console.log('wrote', pdf);
