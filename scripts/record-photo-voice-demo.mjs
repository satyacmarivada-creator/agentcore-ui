// Records the photo report and voice demo (spec 003) as PNG frames plus an ffmpeg concat list.
// The microphone is a fake device that plays SPEECH_WAV (a spoken sentence followed by silence).
// Waiting for the local models is fast-forwarded and marked on screen; retries are captioned.
// Env: PW_PATH (playwright package.json), OUT (frames dir), URL (UI), PHOTO (a photo of a problem), SPEECH_WAV.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(process.env.PW_PATH);
const { chromium } = require('playwright');

const OUT = process.env.OUT;
const URL = process.env.URL ?? 'http://localhost:5173';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${process.env.SPEECH_WAV}`],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light',
  permissions: ['microphone'] });
await ctx.addInitScript(() => localStorage.setItem('parks.resident', 'demo-resident-casey'));
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
let n = 0;
const list = [];

async function snap(seconds) {
  const file = `f${String(n++).padStart(5, '0')}.png`;
  await page.screenshot({ path: `${OUT}/${file}` });
  list.push({ file, seconds });
}
async function overlay(id, html, css) {
  await page.evaluate(([id, html, css]) => {
    let el = document.getElementById(id);
    if (!el) { el = document.createElement('div'); el.id = id; document.body.appendChild(el); }
    el.setAttribute('style', css);
    el.innerHTML = html;
  }, [id, html, css]);
}
const removeOverlay = (id) => page.evaluate((id) => document.getElementById(id)?.remove(), id);

const CARD = 'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
  'background:#0f172a;color:#fff;font:600 40px system-ui;z-index:9999;text-align:center;gap:18px';
const CAPTION = 'position:fixed;left:calc(50% + 150px);transform:translateX(-50%);top:64px;background:rgba(15,23,42,.92);' +
  'color:#fff;padding:10px 18px;border-radius:10px;font:500 18px system-ui;z-index:9998;max-width:860px;text-align:center';
const BADGE = 'position:fixed;top:120px;right:24px;background:#f59e0b;color:#111;padding:8px 14px;border-radius:999px;' +
  'font:600 15px system-ui;z-index:9998';

async function card(title, subtitle, seconds) {
  await overlay('card', `<div>${title}</div><div style="font:400 22px system-ui;color:#cbd5e1;max-width:900px">${subtitle}</div>`, CARD);
  await snap(seconds);
  await removeOverlay('card');
}
async function caption(text, seconds = 2.5) {
  await overlay('caption', text, CAPTION);
  await snap(seconds);
}

const replies = () => page.locator('.msg.agent:not(:has(.thinking)), .msg.error').count();

// Press Enter, fast-forward the wait, and return the reply and its trace text.
async function sendAndWait(label) {
  const before = await replies();
  await page.locator('textarea').focus();
  await page.keyboard.press('Enter');
  const start = Date.now();
  while ((await replies()) <= before) {
    await overlay('badge', `▶▶ fast-forwarded: local models working… ${Math.round((Date.now() - start) / 1000)}s`, BADGE);
    await snap(0.12);
    await page.waitForTimeout(1000);
    if (Date.now() - start > 1800000) throw new Error('timeout waiting for agent');
  }
  await removeOverlay('badge');
  await page.waitForTimeout(400);
  const reply = await page.locator('.msg .bubble').last().innerText();
  const trace = (await page.locator('.msg').last().locator('.trace').textContent().catch(() => '')) ?? '';
  console.log(`\n## ${label}\n-> ${reply.slice(0, 400)}\n   (${Math.round((Date.now() - start) / 1000)}s real)`);
  await page.evaluate(() => document.querySelector('main').scrollTo(0, 1e6));
  await snap(4);
  return { reply, trace };
}
async function type(prompt) {
  await page.locator('textarea').click();
  for (let i = 1; i <= prompt.length; i += 2) {
    await page.fill('textarea', prompt.slice(0, i));
    await snap(0.05);
  }
  await page.fill('textarea', prompt);
  await snap(0.5);
}
async function step(text, prompts, expect) {
  await caption(text, 1.5);
  for (let i = 0; i < prompts.length; i++) {
    if (i > 0) await caption('↻ Retry in other words (the small local model did not finish the step)', 2);
    await type(prompts[i]);
    const r = await sendAndWait(prompts[i]);
    if (!expect || expect(r)) { await overlay('caption', text, CAPTION); return r; }
  }
  throw new Error(`step failed: ${text}`);
}
const previewed = (r) => r.trace.includes(`request_problem_report status=success result='{"status": "NOT FILED YET"`);
const filed = (r) => r.trace.includes('"report_code"');

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForSelector('.status.up', { timeout: 30000 });
await card('Photo problem reports and voice input',
  'A + button for photos · a microphone for speech · everything runs on this laptop', 4);
await snap(1);

await caption('1. The new + button. Video is listed as coming later.', 1);
await page.getByLabel('Add photos and more').click();
await page.waitForTimeout(300);
await snap(3);

await caption('2. Add a photo of a broken bench. It is made smaller in the browser before sending.', 1);
const [chooser] = await Promise.all([page.waitForEvent('filechooser'),
  page.getByRole('menuitem', { name: /Add photo/ }).click()]);
await chooser.setFiles(process.env.PHOTO);
await page.locator('.attachment img').waitFor();
await page.waitForTimeout(300);
await snap(2.5);

await caption('3. Speak instead of typing: the speech is turned into text on this laptop (Whisper).', 1.5);
await page.getByLabel('Speak instead of typing').click();
for (let i = 0; i < 16; i++) { await page.waitForTimeout(250); await snap(0.25); }
await page.getByLabel('Stop recording').click();
const start = Date.now();
while (!(await page.locator('textarea').inputValue())) {
  await snap(0.25);
  await page.waitForTimeout(250);
  if (Date.now() - start > 120000) throw new Error('no transcription');
}
console.log('transcribed:', await page.locator('textarea').inputValue(), `${Date.now() - start}ms`);
await caption('3. The words land in the box to check before sending. The recording is not kept.', 3);

let r = null;
await caption('4. The vision model describes the photo; the agent prepares a report. Nothing is filed yet.', 1.5);
r = await sendAndWait('(spoken) photo + text');
if (!previewed(r)) {
  r = await step('4. The vision model describes the photo; the agent prepares a report. Nothing is filed yet.',
    ['Please report it: the bench at Pavilion B is broken', 'Report a broken bench at Pavilion B'], previewed);
}
await page.locator('.trace summary').last().click();
await page.waitForTimeout(300);
await page.evaluate(() => document.querySelector('main').scrollTo(0, 1e6));
await caption('4. The trace shows the photo description step and the report tool (not filed yet).', 4.5);
await page.locator('.trace summary').last().click();

await step('5. Filed only when the resident confirms in a later message. They get a report code.',
  ['Yes, please file it', 'Yes, file the report'], filed);
await snap(1);

await caption('6. Reload the page: the conversation comes back with its photo.', 1);
await page.reload({ waitUntil: 'networkidle' });
await page.waitForSelector('.status.up', { timeout: 30000 });
await page.waitForSelector('.sent-photo');
await page.evaluate(() => document.querySelector('main').scrollTo(0, 0));
await page.waitForTimeout(300);
await snap(3.5);
await removeOverlay('caption');
await card('What this shows',
  'Photo described by a local vision model · report filed by code only after a later "yes" · ' +
  'facility must be named by the resident · speech to text on the laptop, audio not kept' +
  '<br><br><span style="font-size:16px;color:#94a3b8">Photo: "Broken Bench" by Rob Swystun, CC BY 2.0, via Wikimedia Commons</span>', 5);

const lines = list.flatMap(({ file, seconds }) => [`file '${file}'`, `duration ${seconds}`]);
lines.push(`file '${list[list.length - 1].file}'`);
fs.writeFileSync(`${OUT}/frames.txt`, lines.join('\n') + '\n');
console.log(`\n${list.length} frames, ${list.reduce((a, f) => a + f.seconds, 0).toFixed(1)}s of video`);
await browser.close();
