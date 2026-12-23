// Records two demos as PNG frames plus an ffmpeg concat list:
//   SCENARIO=short-term  conversation history: private conversations, a quote that survives a restart, the sidebar
//   SCENARIO=long-term   remembered details with permission, reuse in a new chat, "my usual", Forget me
// Waiting for the local model is fast-forwarded, and retries (the small model sometimes stumbles) are shown on
// screen, so the video never hides what happened.
// Env: PW_PATH (playwright package.json), OUT (frames dir), URL (UI), RESTART_CMD (restarts the agent; short-term).
import { createRequire } from 'module';
import { execSync } from 'child_process';
import fs from 'fs';
const require = createRequire(process.env.PW_PATH);
const { chromium } = require('playwright');

const OUT = process.env.OUT;
const URL = process.env.URL ?? 'http://localhost:5173';
const SCENARIO = process.env.SCENARIO ?? 'short-term';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
let page;                                     // the page being filmed
let n = 0;
const list = [];

async function newResident(id) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' });
  await ctx.addInitScript((rid) => localStorage.setItem('parks.resident', rid), id);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', (d) => d.accept());
  await p.goto(URL, { waitUntil: 'networkidle' });
  await p.waitForSelector('.status.up', { timeout: 30000 });
  return p;
}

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
const CAPTION = 'position:fixed;left:calc(50% + 150px);transform:translateX(-50%);bottom:110px;background:rgba(15,23,42,.92);' +
  'color:#fff;padding:10px 18px;border-radius:10px;font:500 18px system-ui;z-index:9998;max-width:860px;text-align:center';
const BADGE = 'position:fixed;top:70px;right:24px;background:#f59e0b;color:#111;padding:8px 14px;border-radius:999px;' +
  'font:600 15px system-ui;z-index:9998';
const WHO = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);background:#7c3aed;color:#fff;padding:6px 14px;' +
  'border-radius:999px;font:600 14px system-ui;z-index:9998';
const HILITE = 'position:fixed;left:8px;width:284px;border:3px solid #f59e0b;border-radius:10px;z-index:9997;pointer-events:none';

async function card(title, subtitle, seconds) {
  await overlay('card', `<div>${title}</div><div style="font:400 22px system-ui;color:#cbd5e1;max-width:900px">${subtitle}</div>`, CARD);
  await snap(seconds);
  await removeOverlay('card');
}
async function caption(text, seconds = 2.5) {
  await overlay('caption', text, CAPTION);
  await snap(seconds);
}
async function highlight(selector, seconds) {   // draw a box around a sidebar section
  const box = await page.locator(selector).boundingBox();
  await overlay('hilite', '', `${HILITE};top:${box.y - 6}px;height:${box.height + 12}px`);
  await snap(seconds);
  await removeOverlay('hilite');
}

// Type a prompt, fast-forward the model's thinking, and return the reply and its trace text.
async function send(prompt) {
  for (let i = 1; i <= prompt.length; i += 2) {
    await page.fill('textarea', prompt.slice(0, i));
    await snap(0.05);
  }
  await page.fill('textarea', prompt);
  await snap(0.5);
  const before = await page.locator('.msg.agent:not(:has(.thinking)), .msg.error').count();
  await page.keyboard.press('Enter');
  const start = Date.now();
  while ((await page.locator('.msg.agent:not(:has(.thinking)), .msg.error').count()) <= before) {
    await overlay('badge', `⏩ fast-forwarded: local model thinking… ${Math.round((Date.now() - start) / 1000)}s`, BADGE);
    await snap(0.12);
    await page.waitForTimeout(1000);
    if (Date.now() - start > 300000) throw new Error('timeout waiting for agent');
  }
  await removeOverlay('badge');
  await page.waitForTimeout(400);
  const reply = await page.locator('.msg .bubble').last().innerText();
  const trace = (await page.locator('.msg').last().locator('.trace').textContent().catch(() => '')) ?? '';
  console.log(`\n## ${prompt}\n-> ${reply.slice(0, 300)}\n   (${Math.round((Date.now() - start) / 1000)}s real)`);
  await snap(3.2);
  return { reply, trace };
}

// Ask, and if the expected tool result is missing, retry in other words; the retry is captioned in the video.
async function step(text, prompts, expect) {
  await caption(text, 1.5);
  for (let i = 0; i < prompts.length; i++) {
    if (i > 0) await caption(`↻ Retry in other words (the small local model did not finish the step)`, 2);
    const r = await send(prompts[i]);
    if (!expect || expect(r)) { await overlay('caption', text, CAPTION); return r; }
  }
  throw new Error(`step failed: ${text}`);
}
const quoted = (r) => r.trace.includes('"quote_id"');
const booked = (r) => /confirm_reservation status=success result='\{"confirmation_code"/.test(r.trace);
const saved = (r) => r.trace.includes('"remembered"');

async function openTrace() {
  await page.locator('.trace summary').last().click();
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector('main').scrollTo(0, 1e6));
  await snap(4);
  await page.locator('.trace summary').last().click();
}

if (SCENARIO === 'short-term') {
  page = await newResident('demo-resident-jordan');
  await card('Short-term memory: conversation history',
    'Each resident has their own conversations · they survive restarts · history list, reopen, delete', 4);
  await snap(1.5);

  await step('1. Jordan asks for a quote. It belongs to this conversation only, and nothing is booked yet.',
    ['Book Pavilion A on Saturday December 26 from 1 PM to 4 PM for Jordan Lee, jordan@example.com, 25 people',
      'Please quote Pavilion A on Saturday December 26, 1 PM to 4 PM, for Jordan Lee, jordan@example.com, 25 people'],
    quoted);

  const jordan = page;
  page = await newResident('demo-resident-sam');
  await overlay('who', 'Another resident, in a different browser', WHO);
  await snap(2);
  await step('2. Another resident says "yes". Their conversation has no quote, so nothing is booked.',
    ['Yes, book this reservation'], null);
  await caption('2. Another resident says "yes". Their conversation has no quote, so nothing is booked.', 2.5);
  await page.context().close();

  page = jordan;
  await caption('3. Restarting the agent. Conversations are stored in the database, not in the agent\'s memory.', 2.5);
  execSync(process.env.RESTART_CMD, { stdio: 'inherit' });
  await overlay('card', '<div>⟳ Agent restarted</div><div style="font:400 22px system-ui;color:#cbd5e1">and the page reloaded</div>', CARD);
  await snap(2.5);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.status.up', { timeout: 60000 });
  await page.waitForSelector('.msg.agent');
  await removeOverlay('card');
  await caption('3. After the restart and a reload, Jordan\'s conversation is back.', 3.5);

  await step('4. Jordan confirms. The quote survived the restart, so the booking is made.',
    ['Yes, book this reservation', 'Yes, please confirm the booking', 'Yes, confirm quote Q1'], booked);
  await openTrace();

  await caption('5. New chat starts a new conversation. The first one stays in the sidebar.', 2);
  await page.click('button.new-chat');
  await snap(1.5);
  await step('5. New chat starts a new conversation. The first one stays in the sidebar.',
    ['Is Tennis Court 1 free on Monday December 28?'], null);
  await highlight('.conversations', 3);

  await caption('6. Reopen the first conversation, with its messages and traces.', 1.5);
  await page.locator('.conversations li button.open').last().click();
  await page.waitForTimeout(800);
  await snap(3.5);

  await caption('7. Delete a conversation (the booking is kept). Conversations are also deleted after 30 days.', 1.5);
  await page.locator('.conversations li').first().hover();
  await snap(1.2);
  await page.locator('.conversations li button.delete').first().click();
  await page.waitForTimeout(800);
  await snap(3);
  await removeOverlay('caption');
  await card('What this shows',
    'Separate conversations per resident · quotes tied to their conversation · ' +
    'history survives restarts · list, reopen, delete · all stored locally in SQLite', 4.5);
} else {
  page = await newResident('demo-resident-alex-2');
  await card('Long-term memory',
    'Name and email remembered only with permission · usual booking calculated from real bookings · Forget me', 4);
  await snap(1.5);

  await step('1. Alex checks a pavilion, then books it, giving name and email.',
    ['Is Pavilion B free on Sunday December 27?'], null);
  await step('1. Alex checks a pavilion, then books it, giving name and email.',
    ['Book it from 10 AM to 12 PM for Alex Kim, alex@example.com, 12 people',
      'Please quote Pavilion B on Sunday December 27, 10 AM to 12 PM, for Alex Kim, alex@example.com, 12 people'],
    quoted);
  await step('2. After the booking, the agent offers to remember the name and email.',
    ['Yes, book this reservation', 'Yes, please confirm the booking', 'Yes, confirm quote Q1'], booked);
  await step('3. Saved only because Alex agrees in a later message.',
    ['Yes, please remember my name and email', 'Yes, save my details'], saved);
  await highlight('.remembered', 3);

  await caption('4. In a new chat, Alex books again without giving name or email.', 1.5);
  await page.click('button.new-chat');
  await snap(1);
  await step('4. In a new chat, Alex books again without giving name or email.',
    ['Is Pavilion B free on Sunday January 3?'], null);
  await step('4. In a new chat, Alex books again without giving name or email.',
    ['Book it from 10 AM to 12 PM for 12 people',
      'Book Pavilion B on Sunday January 3 from 10 AM to 12 PM for 12 people',
      'Please quote Pavilion B on Sunday January 3, 10 AM to 12 PM, for 12 people, using my saved details'],
    quoted);
  await step('4. The quote uses the remembered name and email. Alex confirms.',
    ['Yes, book this reservation', 'Yes, please confirm the booking', 'Yes, confirm the quote'], booked);
  await caption('5. Two matching bookings: the usual booking is calculated in code from them.', 1);
  await highlight('.remembered', 3.5);

  await caption('6. "My usual" in a new chat.', 1);
  await page.click('button.new-chat');
  await snap(1);
  await step('6. "My usual": facility, time and party size come from Alex\'s past bookings.',
    ['Book my usual on Saturday January 9', 'Quote my usual booking on Saturday January 9'], quoted);
  await openTrace();

  await step('7. Ask what is remembered: the tool returns exactly what is stored.',
    ['What do you remember about me?'], (r) => r.trace.includes('what_do_you_remember'));

  await caption('8. Forget me erases the saved details and usual booking. Bookings are kept.', 1.5);
  await page.locator('button.forget').click();
  await page.waitForSelector('.remembered dl', { state: 'detached' });
  await page.waitForTimeout(500);
  await highlight('.remembered', 3.5);
  await removeOverlay('caption');
  await card('What this shows',
    'Memory written by code, never by the model · saved only with permission · ' +
    'used as grounded details · visible, and erasable with Forget me', 4.5);
}

const lines = list.flatMap(({ file, seconds }) => [`file '${file}'`, `duration ${seconds}`]);
lines.push(`file '${list[list.length - 1].file}'`);
fs.writeFileSync(`${OUT}/frames.txt`, lines.join('\n') + '\n');
console.log(`\n${list.length} frames, ${list.reduce((a, f) => a + f.seconds, 0).toFixed(1)}s of video`);
await browser.close();
