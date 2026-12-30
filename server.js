const express = require('express');
const path = require('path');
const { fetchIpoData, fetchIpoDetails } = require('./scraper');
const { registerAuthRoutes, requireAuth } = require('./auth');
const { registerSupportRoutes } = require('./support');

function createApp() {
  const app = express();
  let lastKnownData = null;
  const detailsCache = new Map();

  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));
  registerAuthRoutes(app);
  registerSupportRoutes(app, requireAuth);

  app.get('/api/ipos', requireAuth, async (_req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    try {
      const data = await fetchIpoData();
      lastKnownData = data;
      return res.json({ ...data, live: true });
    } catch (err) {
      if (lastKnownData) {
        return res.json({
          ...lastKnownData,
          live: false,
          stale: true,
          warning: 'Live fetch failed, showing last synced data: ' + err.message,
        });
      }
      return res.status(502).json({
        error: 'Unable to fetch live IPO Expected Profit & subscription data right now.',
        details: err.message,
      });
    }
  });

  app.get('/api/ipo-details', requireAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const detailUrl = req.query.url;
    if (!detailUrl) {
      return res.status(400).json({ error: 'Missing url parameter' });
    }
    try {
      const details = await fetchIpoDetails(detailUrl);
      detailsCache.set(detailUrl, details);
      return res.json(details);
    } catch (err) {
      if (detailsCache.has(detailUrl)) {
        return res.json({
          ...detailsCache.get(detailUrl),
          stale: true,
        });
      }
      return res.status(502).json({
        error: 'Unable to fetch company details & fundamentals.',
        details: err.message,
      });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, uptime: process.uptime() });
  });

  return app;
}

function startServer(port = process.env.PORT || 3000, host = '127.0.0.1') {
  const app = createApp();
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => {
      const address = server.address();
      resolve({ app, server, port: address.port });
    });
    server.on('error', reject);
  });
}

if (require.main === module) {
  const port = process.env.PORT || 3000;
  startServer(port, '0.0.0.0').then(({ port: actualPort }) => {
    console.log(`IPO Expected Profit Tracker running at http://localhost:${actualPort}`);
  });
}

module.exports = { createApp, startServer };
