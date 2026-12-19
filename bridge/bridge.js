/*
  Park-Vision - laptop BRIDGE (Vercel version)
  ---------------------------------------------
  The website lives on Vercel. This small program runs on your laptop and does 2 jobs:
    1. Reads the Arduino over USB and sends the latest reading to your website (/api/ingest).
    2. Gets the number of active bookings back and sends it to the Arduino ("B2"), so the LCD shows it.

  Settings: copy config.example.json to config.json and fill in siteUrl + key.

  Run:
    npm start                     -> auto-detect the Arduino port
    node bridge.js --port COM3    -> choose the port yourself
    npm run demo                  -> no Arduino needed, sends fake data (for testing)

  While it runs you can type  clear  + Enter to cancel ALL bookings.
*/
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const args = process.argv.slice(2);
const getArg = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const DEMO = args.includes('--demo');
const BAUD_RATE = 9600;            // must match Serial.begin() in the Arduino sketch
const HEARTBEAT_MS = 5000;         // send at least this often, even when nothing changed
const MIN_GAP_MS = 500;            // but never faster than this (protects the free plan)

let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')); }
catch (e) { /* env variables are also accepted */ }
const SITE = String(process.env.PV_SITE || cfg.siteUrl || '').replace(/\/+$/, '');
const KEY = process.env.PV_KEY || cfg.key || '';
if (!/^https?:\/\//.test(SITE) || !KEY) {
  console.error('\nconfig.json is missing or incomplete.');
  console.error('Copy config.example.json to config.json, then fill in siteUrl and key.\n');
  process.exit(1);
}

let serialPort = null;
let latest = null;            // last good reading object
let latestJson = '';
let lastSentJson = '';
let lastSentAt = 0;
let booked = 0;               // booking count last told to us by the website
let lastOkAt = 0;
let sending = false;
let okBefore = null;

function say(msg) { console.log(new Date().toLocaleTimeString() + '  ' + msg); }

/* ---------- send to the website ---------- */
async function post(pathname, body) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(SITE + pathname, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-pv-key': KEY },
      body: JSON.stringify(body || {}),
      signal: ctrl.signal
    });
    const text = await r.text();
    let data = {}; try { data = JSON.parse(text); } catch (e) { /* not json */ }
    return { status: r.status, data };
  } finally { clearTimeout(to); }
}

async function pump() {
  if (sending || !latest) return;
  const now = Date.now();
  const changed = latestJson !== lastSentJson;
  if (now - lastSentAt < MIN_GAP_MS) return;
  if (!changed && now - lastSentAt < HEARTBEAT_MS) return;
  sending = true;
  try {
    const { status, data } = await post('/api/ingest', latest);
    lastSentAt = Date.now();
    if (status === 200) {
      lastSentJson = latestJson; lastOkAt = Date.now(); booked = Number(data.booked) || 0;
      if (okBefore !== true) say('Website se connection OK. Data jaa raha hai.');
      okBefore = true;
    } else {
      if (okBefore !== false || status === 401) say(status === 401 ? 'Website ne key reject ki. config.json ki "key" aur Vercel ka INGEST_KEY same hone chahiye.' : `Website ne error diya (${status}): ${data.error || ''}`);
      okBefore = false;
    }
  } catch (e) {
    lastSentAt = Date.now();
    if (okBefore !== false) say('Website tak data nahi pahuncha (internet check karo). Dobara try karunga...');
    okBefore = false;
  } finally { sending = false; }
}

function handleLine(line) {
  try {
    const obj = JSON.parse(line.trim());
    if (!obj || !Array.isArray(obj.slots) || obj.slots.length === 0 || obj.slots.length > 60) return;
    latest = obj; latestJson = JSON.stringify(obj);
    pump();
  } catch (e) { /* half-received line, ignore */ }
}

/* ---------- tell the Arduino how many bookings are active ---------- */
setInterval(() => {
  if (serialPort && serialPort.isOpen && Date.now() - lastOkAt < 12000) serialPort.write(`B${booked}\n`);
}, 2000);
setInterval(pump, 250);

/* ---------- Arduino over USB ---------- */
let retryTimer = null;
const scheduleRetry = () => { if (!retryTimer) retryTimer = setTimeout(() => { retryTimer = null; startSerial(); }, 3000); };

async function startSerial() {
  let SerialPort, ReadlineParser;
  try {
    const sp = require('serialport');
    SerialPort = sp.SerialPort;
    ReadlineParser = sp.ReadlineParser || require('@serialport/parser-readline').ReadlineParser;
  } catch (e) { console.error('Package "serialport" missing. Run:  npm install'); process.exit(1); }

  let portPath = getArg('--port') || cfg.serialPort;
  if (!portPath) {
    const list = await SerialPort.list();
    const guess = list.find((p) => /arduino|wch|ch340|ftdi|silicon|usb serial/i.test(`${p.manufacturer || ''} ${p.friendlyName || ''}`)) || list[0];
    if (!guess) { say('Arduino nahi mila. USB cable lagao... (dobara dekh raha hoon)'); return scheduleRetry(); }
    portPath = guess.path;
  }
  say(`Arduino khol raha hoon: ${portPath}`);
  const port = new SerialPort({ path: portPath, baudRate: BAUD_RATE }, (err) => {
    if (err) {
      say(`Port nahi khula (${err.message}). Arduino IDE ka Serial Monitor band karo.`);
      scheduleRetry();
    } else { say('Arduino connected. Data ka intezaar...'); serialPort = port; }
  });
  port.pipe(new ReadlineParser({ delimiter: '\n' })).on('data', handleLine);
  port.on('close', () => { say('Arduino disconnect ho gaya. Dobara try...'); serialPort = null; scheduleRetry(); });
  port.on('error', (e) => say('Serial error: ' + e.message));
}

/* ---------- demo (fake Arduino) ---------- */
function startDemo() {
  say('DEMO MODE: nakli data bhej raha hoon. Arduino ki zaroorat nahi.');
  const sim = { slots: [1,0,1,0,0,1,0,0,0,0,0,1,0,0,1,0,1,0,0,0], live: [7,8,9,10], gate: 0, dir: 0, in: 0, out: 0 };
  const push = () => handleLine(JSON.stringify(sim));
  push(); setInterval(push, 1000);
  setInterval(() => {
    const slot = sim.live[Math.floor(Math.random() * sim.live.length)], k = slot - 1;
    sim.slots[k] = sim.slots[k] ? 0 : 1;
    if (sim.slots[k]) sim.in++; else sim.out++;
    sim.gate = 1; sim.dir = sim.slots[k] ? 1 : 2; push();
    setTimeout(() => { sim.gate = 0; sim.dir = 0; push(); }, 2600);
  }, 8000);
}

console.log(`\nPark-Vision bridge chal raha hai.\n  Website: ${SITE}\n  Type  clear  + Enter  = saari bookings cancel.\n`);
if (DEMO) startDemo(); else startSerial();

if (process.stdin.isTTY) {
  readline.createInterface({ input: process.stdin }).on('line', async (line) => {
    if (line.trim().toLowerCase() !== 'clear') return;
    try {
      const { status, data } = await post('/api/clear');
      say(status === 200 ? `${data.cleared} booking(s) cancel ho gayi.` : `Clear fail (${status}).`);
    } catch (e) { say('Clear fail: internet check karo.'); }
  });
}
