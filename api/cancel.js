const { cancel, rateLimited } = require('../lib/core');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  try {
    if (await rateLimited(req, 'cancel', 20)) return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
    const [code, data] = await cancel(req.body && req.body.code);
    res.status(code).json(data);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server problem. Please try again.' });
  }
};
