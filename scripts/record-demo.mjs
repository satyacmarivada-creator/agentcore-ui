// Records a demo of the Parks & Rec agent as PNG frames plus an ffmpeg concat list.
// Waiting for the local model is fast-forwarded, with an on-screen badge saying so.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(process.env.PW_PATH);
const { chromium } = require('playwright');

const OUT = process.env.OUT;          // frames directory
const URL = process.env.URL ?? 'http://localhost:5173';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: 'light' });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));

let n = 0;
const list = [];
async function snap(seconds) {
  const file = `f${String(n++).padStart(5, '0')}.png`;
  await page.screenshot({ path: `${OUT}/${file}` });
  list.push({ file, seconds });
}

// On-page overlays (only for the video; not part of the app).
async function overlay(id, html, css) {
  await page.evaluate(([id, html, css]) => {
    let el = document.getElementById(id);
    if (!el) { el = document.createElement('div'); el.id = id; document.body.appendChild(el); }
    el.setAttribute('style', css);
    el.innerHTML = html;
  }, [id, html, css]);
}
async function removeOverlay(id) {
  await page.evaluate((id) => document.getElementById(id)?.remove(), id);
}
const CARD = 'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
  'background:#0f172a;color:#fff;font:600 40px system-ui;z-index:9999;text-align:center;gap:18px';
const CAPTION = 'position:fixed;left:50%;transform:translateX(-50%);bottom:110px;background:rgba(15,23,42,.92);color:#fff;' +
  'padding:10px 18px;border-radius:10px;font:500 18px system-ui;z-index:9998;max-width:900px;text-align:center';
const BADGE = 'position:fixed;top:70px;right:24px;background:#f59e0b;color:#111;padding:8px 14px;border-radius:999px;' +
  'font:600 15px system-ui;z-index:9998';

async function card(title, subtitle, seconds) {
  await overlay('card', `<div>${title}</div><div style="font:400 22px system-ui;color:#cbd5e1;max-width:900px">${subtitle}</div>`, CARD);
  await snap(seconds);
  await removeOverlay('card');
}

async function ask(prompt, caption, { openTrace = false } = {}) {
  await overlay('caption', caption, CAPTION);
  await snap(1.2);
  for (let i = 1; i <= prompt.length; i += 2) {          // typing effect
    await page.fill('textarea', prompt.slice(0, i));
    await snap(0.06);
  }
  await page.fill('textarea', prompt);
  await snap(0.5);
  const before = await page.locator('.msg.agent:not(:has(.thinking)), .msg.error').count();
  await page.keyboard.press('Enter');
  const start = Date.now();
  for (;;) {                                              // fast-forward the wait
    const done = (await page.locator('.msg.agent:not(:has(.thinking)), .msg.error').count()) > before;
    if (done) break;
    const s = Math.round((Date.now() - start) / 1000);
    await overlay('badge', `⏩ fast-forwarded: local model thinking… ${s}s`, BADGE);
    await snap(0.12);
    await page.waitForTimeout(1000);
    if (Date.now() - start > 300000) throw new Error('timeout waiting for agent');
  }
  await removeOverlay('badge');
  await page.waitForTimeout(300);
  const reply = await page.locator('.msg .bubble').last().innerText();
  const trace = await page.locator('.trace').last().innerText().catch(() => '');
  console.log(`\n## ${prompt}\n-> ${reply}\n   [${trace.split('\n')[0]}] (${Math.round((Date.now() - start) / 1000)}s real)`);
  await snap(3.5);
  if (openTrace) {
    await page.locator('.trace summary').last().click();
    await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelector('main').scrollTo(0, 1e6));
    await snap(4.5);
  }
  return reply;
}

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForSelector('.status.up', { timeout: 15000 });

await card('Parks &amp; Recreation Reservations Agent',
  'Amazon Bedrock AgentCore · Strands Agents · local LLM (qwen2.5:3b via Ollama) · SQLite', 3.5);
await snap(2);   // start screen with example questions

const steps = [
  ['What picnic pavilions do you have?', '1. Ask in plain language: the agent looks up facilities with a tool', {}],
  ['Is Pavilion A free on Saturday, December 19?', '2. Check availability: real data from the reservations database', {}],
  ['Book Pavilion A on Saturday, December 19 from 1 PM to 4 PM',
    '3. Start a booking without contact details: the agent must ask, never invent them', { openTrace: true }],
  ['Jordan Lee, jordan@example.com, 25 people', '4. Quote first: nothing is booked until the user confirms', {}],
  ['Yes, book this reservation', '5. Confirmed in a separate message: booking saved, confirmation code issued', { openTrace: true }],
];
for (const [prompt, caption, opts] of steps) await ask(prompt, caption, opts);
await removeOverlay('caption');
await snap(1.5);

await card('What this shows',
  'Tool use against a real database · confirmation enforced in code · ' +
  'details must come from the user · every model and tool step traced', 4.5);

// ffmpeg concat list (the last file is repeated, as the concat demuxer requires)
const lines = list.flatMap(({ file, seconds }) => [`file '${file}'`, `duration ${seconds}`]);
lines.push(`file '${list[list.length - 1].file}'`);
fs.writeFileSync(`${OUT}/frames.txt`, lines.join('\n') + '\n');
console.log(`\n${list.length} frames, ${list.reduce((a, f) => a + f.seconds, 0).toFixed(1)}s of video`);
await browser.close();
