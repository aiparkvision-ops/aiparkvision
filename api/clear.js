// Cancels ALL bookings. Only the bridge (with the secret key) can call it.
const { clearAll, safeEqual } = require('../lib/core');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  const key = process.env.INGEST_KEY;
  if (!key || !safeEqual(req.headers['x-pv-key'] || '', key)) return res.status(401).json({ error: 'Wrong key.' });
  try { res.status(200).json({ ok: true, cleared: await clearAll() }); }
  catch (e) { console.error(e); res.status(500).json({ error: 'Server problem.' }); }
};
