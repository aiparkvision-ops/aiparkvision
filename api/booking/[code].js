const { lookup, rateLimited } = require('../../lib/core');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (await rateLimited(req, 'lookup', 30)) return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
    const [code, data] = await lookup(req.query && req.query.code);
    res.status(code).json(data);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server problem. Please try again.' });
  }
};
