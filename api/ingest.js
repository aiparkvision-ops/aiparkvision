// The laptop bridge sends the Arduino reading here. Protected by a secret key (INGEST_KEY).
const { ingest, safeEqual } = require('../lib/core');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  const key = process.env.INGEST_KEY;
  if (!key || key.length < 12) return res.status(500).json({ error: 'INGEST_KEY is not set on Vercel (or too short).' });
  if (!safeEqual(req.headers['x-pv-key'] || '', key)) return res.status(401).json({ error: 'Wrong key.' });
  const obj = req.body;
  if (!obj || !Array.isArray(obj.slots) || obj.slots.length === 0 || obj.slots.length > 60) {
    return res.status(400).json({ error: 'Bad data.' });
  }
  try {
    res.status(200).json({ ok: true, booked: await ingest(obj) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server problem.' });
  }
};
