const { fetchIpoData } = require('../scraper');

module.exports = async function handler(_req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  try {
    const data = await fetchIpoData();
    return res.status(200).json({ ...data, live: true });
  } catch (err) {
    return res.status(502).json({
      error: 'Unable to fetch live IPO GMP & subscription data right now.',
      details: err.message,
    });
  }
};
