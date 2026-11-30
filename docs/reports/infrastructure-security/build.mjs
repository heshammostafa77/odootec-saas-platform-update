#!/usr/bin/env node
// Prints report.html to ../OdooTec-Infrastructure-Security-Overview.pdf with headless Chromium.
//
// The tool is not a project dependency. Install it once into a folder outside Git (the same folder
// works for docs/reports/hmlab-infrastructure/build.mjs):
//   npm install --prefix ~/.cache/hmlab-report playwright-core@1.49.1
//   npx --prefix ~/.cache/hmlab-report playwright-core install chromium   # if no Chromium is cached
//   REPORT_TOOLS=~/.cache/hmlab-report node docs/reports/infrastructure-security/build.mjs
// CHROMIUM_PATH may point at an existing Chromium or Chrome binary instead.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const tools = process.env.REPORT_TOOLS;
if (!tools) throw Error('Set REPORT_TOOLS to the folder holding playwright-core.');
const require = createRequire(join(resolve(tools), 'package.json'));
const { chromium } = require('playwright-core');

// The footer version comes from the cover page, so the two cannot drift apart.
const version = readFileSync(join(here, 'report.html'), 'utf8').match(/Document version<\/td><td>([^<]+)</)?.[1];
if (!version) throw Error('No "Document version" row found in report.html.');

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage();
await page.goto(pathToFileURL(join(here, 'report.html')).href, { waitUntil: 'load' });
const pdf = join(here, '..', 'OdooTec-Infrastructure-Security-Overview.pdf');
await page.pdf({
  path: pdf, format: 'A4', printBackground: true, preferCSSPageSize: true, tagged: true, outline: true,
  displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: '<div style="font:7.5px DejaVu Sans,Helvetica,Arial,sans-serif;color:#7b8794;width:100%;padding:0 17mm;' +
    'display:flex;justify-content:space-between"><span>OdooTec · Infrastructure Security Overview · v' + version + ' · Confidential</span>' +
    '<span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>'
});
await browser.close();
console.log('wrote', pdf);
