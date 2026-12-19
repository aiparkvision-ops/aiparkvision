// Park-Vision core logic for the Vercel version. Same rules as the laptop server.js,
// but the data lives in Redis so it survives between requests.
const crypto = require('crypto');
const { cmd, pipe } = require('./redis');

const HOLD_MINUTES = Number(process.env.HOLD_MINUTES || 15);
const MAX_PER_IP = Number(process.env.MAX_PER_IP || 4);
const STALE_MS = 15000;                  // laptop sends at least every 5 s; 15 s of silence = offline
const KEEP_FINISHED_S = 30 * 60;         // finished bookings stay checkable for 30 min
const MAX_EVENTS = 20;

const K = {
  live: 'pv:live', act: 'pv:act', events: 'pv:events',
  book: (c) => 'pv:b:' + c, slot: (n) => 'pv:slot:' + n, veh: (v) => 'pv:veh:' + v
};

const ipHash = (ip) => crypto.createHash('sha256').update('pv|' + ip).digest('hex').slice(0, 12);
function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.headers['x-real-ip'] || 'unknown';
}
const cleanCode = (s) => String(s || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 10);
const vehicleKey = (v) => v.replace(/[^A-Z0-9]/g, '');
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } };

const evCmd = (slot, type) => ['LPUSH', K.events, JSON.stringify({ t: new Date().toISOString(), slot, type })];
const evTrim = () => ['LTRIM', K.events, 0, MAX_EVENTS - 1];

// simple fixed-window rate limit, per visitor
async function rateLimited(req, name, max) {
  const key = `pv:rl:${name}:${ipHash(clientIp(req))}`;
  const r = await pipe([['INCR', key], ['EXPIRE', key, 60, 'NX']]);
  return r[0] > max;
}

// finish a booking (expired / cancelled / arrived) and free its locks
async function endBooking(b, status, eventType) {
  b.status = status;
  b.endedAt = Date.now();
  await pipe([
    ['SET', K.book(b.code), JSON.stringify(b), 'EX', KEEP_FINISHED_S],
    ['SREM', K.act, b.code],
    ['DEL', K.slot(b.slot)],
    ['DEL', K.veh(vehicleKey(b.vehicle))],
    evCmd(b.slot, eventType), evTrim()
  ]);
}

// returns the list of active bookings, expiring old ones and marking arrivals on live sensors
async function activeBookings(live) {
  const codes = await cmd('SMEMBERS', K.act);
  if (!codes || !codes.length) return [];
  const raw = await cmd('MGET', ...codes.map(K.book));
  const now = Date.now();
  const out = [];
  for (let i = 0; i < codes.length; i++) {
    const b = parse(raw[i]);
    if (!b) { await cmd('SREM', K.act, codes[i]); continue; }
    if (b.status !== 'active') { await cmd('SREM', K.act, codes[i]); continue; }
    if (b.expiresAt <= now) { await endBooking(b, 'expired', 'expired'); continue; }
    if (live && live.live && live.live.includes(b.slot) && live.slots[b.slot - 1] === 1) {
      await endBooking(b, 'arrived', 'arrived'); continue;
    }
    out.push(b);
  }
  return out;
}

async function getLive() { return parse(await cmd('GET', K.live)); }

async function buildStatus() {
  const live = await getLive();
  const now = Date.now();
  const slots = (live && live.slots) || [];
  const age = live && live.updatedAt ? now - live.updatedAt : null;
  const act = await activeBookings(live);
  const evRaw = await cmd('LRANGE', K.events, 0, MAX_EVENTS - 1);
  const resSet = new Set(act.map((b) => b.slot));
  const states = slots.map((v, i) => (v ? 'occupied' : resSet.has(i + 1) ? 'reserved' : 'free'));
  const occupied = states.filter((s) => s === 'occupied').length;
  const reserved = states.filter((s) => s === 'reserved').length;
  const g = (live && live.gate) || { open: false, dir: 0, in: 0, out: 0 };
  return {
    mode: 'arduino',
    connected: age !== null && age < STALE_MS,
    ageMs: age === null ? 0 : age,
    serverTime: now,
    total: slots.length, occupied, reserved, free: slots.length - occupied - reserved,
    slots, states,
    live: (live && live.live) || [],
    reservations: act.map((b) => ({ slot: b.slot, until: b.expiresAt })),
    gate: { open: !!g.open, dir: g.dir || 0, in: g.in || 0, out: g.out || 0 },
    holdMinutes: HOLD_MINUTES,
    events: (evRaw || []).map(parse).filter(Boolean)
  };
}

// called by the laptop bridge with the latest Arduino reading
async function ingest(obj) {
  const next = obj.slots.map((v) => (Number(v) ? 1 : 0));
  const prev = await getLive();
  const cmds = [];
  if (prev && prev.slots && prev.slots.length === next.length) {
    next.forEach((v, i) => { if (v !== prev.slots[i]) cmds.push(evCmd(i + 1, v ? 'occupied' : 'freed')); });
  }
  const liveSlots = Array.isArray(obj.live)
    ? obj.live.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= next.length) : ((prev && prev.live) || []);
  const i = Number(obj.in) || 0, o = Number(obj.out) || 0;
  if (prev && prev.gate) {
    if (i > prev.gate.in) cmds.push(evCmd(0, 'car_in'));
    if (o > prev.gate.out) cmds.push(evCmd(0, 'car_out'));
  }
  const live = {
    slots: next, live: liveSlots, updatedAt: Date.now(),
    gate: { open: !!Number(obj.gate), dir: Number(obj.dir) || 0, in: i, out: o }
  };
  const list = [['SET', K.live, JSON.stringify(live), 'EX', 3600], ...cmds];
  if (cmds.length) list.push(evTrim());
  await pipe(list);
  const act = await activeBookings(live);      // also marks arrivals
  return act.length;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  let c = 'PV-';
  for (let i = 0; i < 4; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
  return c;
}

async function book(req, body) {
  const live = await getLive();
  const total = live && live.slots ? live.slots.length : 0;
  const age = live && live.updatedAt ? Date.now() - live.updatedAt : null;
  if (!total || age === null || age > STALE_MS) return [503, { error: 'The parking sensors are offline right now. Please try again in a minute.' }];

  const slot = Number(body.slot);
  if (!Number.isInteger(slot) || slot < 1 || slot > total) return [400, { error: 'Please choose a slot first.' }];
  const name = String(body.name || '').replace(/\s+/g, ' ').trim();
  if (!/^[\p{L}\p{N} .'-]{2,30}$/u.test(name)) return [400, { error: 'Please enter your name (2 to 30 letters).' }];
  const vehicle = String(body.vehicle || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!/^[A-Z0-9 -]{4,15}$/.test(vehicle)) return [400, { error: 'Please enter a valid vehicle number, for example RJ 14 AB 1234.' }];
  if (live.slots[slot - 1]) return [409, { error: `Slot P${slot} is taken right now. Please choose another slot.` }];

  const act = await activeBookings(live);
  const me = ipHash(clientIp(req));
  if (act.filter((b) => b.ip === me).length >= MAX_PER_IP) {
    return [429, { error: `You already have ${MAX_PER_IP} active bookings. Cancel one or wait for it to expire.` }];
  }

  const now = Date.now();
  const holdS = HOLD_MINUTES * 60;
  const code = newCode();
  const b = { code, slot, name, vehicle, createdAt: now, expiresAt: now + holdS * 1000, status: 'active', ip: me };

  // SET ... NX is atomic: if two people press Book at the same moment, only one wins.
  const gotSlot = await cmd('SET', K.slot(slot), code, 'NX', 'EX', holdS);
  if (!gotSlot) return [409, { error: `Slot P${slot} was just reserved by someone else. Please choose another slot.` }];
  const gotVeh = await cmd('SET', K.veh(vehicleKey(vehicle)), code, 'NX', 'EX', holdS);
  if (!gotVeh) { await cmd('DEL', K.slot(slot)); return [409, { error: 'This vehicle already has an active booking.' }]; }

  await pipe([
    ['SET', K.book(code), JSON.stringify(b), 'EX', holdS + KEEP_FINISHED_S],
    ['SADD', K.act, code],
    evCmd(slot, 'reserved'), evTrim()
  ]);
  return [200, { code, slot, name, vehicle, expiresAt: b.expiresAt, holdMinutes: HOLD_MINUTES, serverTime: now }];
}

async function cancel(code) {
  const b = parse(await cmd('GET', K.book(cleanCode(code))));
  if (!b) return [404, { error: 'Booking not found.' }];
  if (b.status !== 'active') return [409, { error: 'This booking is already finished.' }];
  await endBooking(b, 'cancelled', 'released');
  return [200, { ok: true }];
}

async function lookup(code) {
  const b = parse(await cmd('GET', K.book(cleanCode(code))));
  if (!b) return [404, { error: 'No booking found with this code.' }];
  let status = b.status;
  if (status === 'active' && b.expiresAt <= Date.now()) status = 'expired';
  return [200, {
    code: b.code, slot: b.slot, status, expiresAt: b.expiresAt,
    vehicle: '\u2022\u2022\u2022\u2022' + b.vehicle.replace(/[^A-Z0-9]/g, '').slice(-4),
    serverTime: Date.now()
  }];
}

// delete every booking (used by the "clear" button in the bridge)
async function clearAll() {
  const codes = await cmd('SMEMBERS', K.act);
  for (const c of codes || []) {
    const b = parse(await cmd('GET', K.book(c)));
    if (b) await endBooking(b, 'cancelled', 'released');
    else await cmd('SREM', K.act, c);
  }
  return (codes || []).length;
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

module.exports = { buildStatus, ingest, book, cancel, lookup, clearAll, rateLimited, safeEqual, cleanCode };
