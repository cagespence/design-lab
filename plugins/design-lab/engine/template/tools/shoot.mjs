// Screenshot one public web page, for the scout's "web" source.
//
//   node tools/shoot.mjs <url> <outFile.png> [--viewport <name from lab.json>] [--selector <css>] [--full] [--wait <ms>]
//
// Renders the page in Playwright and saves a PNG. It never downloads files. Pages behind a sign-in,
// a paywall or a bot check are skipped: the scout picks another page instead.
import { dirname, resolve } from 'node:path';
import { DEFAULT_VIEWPORT, ensureDir, playwright, viewportOptions } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (name, dflt = null) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1]; args.splice(i, 2); return v; };
const full = args.includes('--full') ? (args.splice(args.indexOf('--full'), 1), true) : false;
const viewport = flag('--viewport', DEFAULT_VIEWPORT);
const selector = flag('--selector');
const wait = Number(flag('--wait', '1200'));
const [url, outArg] = args;
if (!/^https?:\/\//.test(url ?? '') || !outArg) {
  console.error('usage: shoot.mjs <https://…> <outFile.png> [--viewport name] [--selector css] [--full] [--wait ms]');
  process.exit(2);
}
const out = resolve(outArg);
ensureDir(dirname(out));
const { chromium } = playwright();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ ...viewportOptions(viewport), acceptDownloads: false });
  const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  if (!res || res.status() >= 400) throw new Error(`HTTP ${res?.status() ?? 'no response'}`);
  await page.waitForTimeout(wait);
  if (selector) await page.locator(selector).first().screenshot({ path: out });
  else await page.screenshot({ path: out, fullPage: full });
  console.log(`saved ${out}`);
} catch (err) {
  console.error(`could not shoot ${url}: ${err.message}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
