const { buildStatus } = require('../lib/core');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  // Browsers never keep it; Vercel's edge keeps it 2 s so many visitors share one answer (saves free-plan quota).
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=2, stale-while-revalidate=2');
  try {
    res.status(200).json(await buildStatus());
  } catch (e) {
    console.error(e);
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({ error: 'Server problem. Please try again.' });
  }
};
