const { fetchIpoDetails } = require('../scraper');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const detailUrl = req.query.url;
  if (!detailUrl) {
    return res.status(400).json({ error: 'Missing url parameter' });
  }
  try {
    const details = await fetchIpoDetails(detailUrl);
    return res.status(200).json(details);
  } catch (err) {
    return res.status(502).json({
      error: 'Unable to fetch company details & fundamentals.',
      details: err.message,
    });
  }
};
