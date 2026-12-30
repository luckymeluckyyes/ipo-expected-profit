const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const DATA_DIR = process.env.USER_DATA_DIR || path.join(__dirname, 'data');
const SUPPORT_FILE = path.join(DATA_DIR, 'support.json');

const ADMIN_EMAILS = new Set(
  (process.env.ADMIN_EMAILS || 'luckyme.luckyyes@gmail.com,abhishek.bisagn@gmail.com')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
);

let pgPool = null;
let pgInitPromise = null;

function getPgPool() {
  if (!process.env.DATABASE_URL) return null;
  if (!pgPool) {
    pgPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL.includes('localhost') || process.env.DATABASE_URL.includes('127.0.0.1')
        ? false
        : { rejectUnauthorized: false },
    });
  }
  return pgPool;
}

async function ensureSupportTable() {
  const pool = getPgPool();
  if (!pool) return null;
  if (!pgInitPromise) {
    pgInitPromise = pool.query(`
      CREATE TABLE IF NOT EXISTS support_items (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_email TEXT,
        type TEXT NOT NULL,
        subject TEXT,
        message TEXT NOT NULL,
        rating INTEGER,
        status TEXT DEFAULT 'Open',
        admin_reply TEXT,
        replied_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);
  }
  await pgInitPromise;
  return pool;
}

function mapPgRow(r) {
  return {
    id: r.id,
    userId: r.user_id,
    userName: r.user_name,
    userEmail: r.user_email || '',
    type: r.type,
    subject: r.subject || '',
    message: r.message,
    rating: r.rating,
    status: r.status || 'Open',
    adminReply: r.admin_reply || '',
    repliedAt: r.replied_at || null,
    createdAt: r.created_at,
  };
}

function readSupportFile() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(SUPPORT_FILE)) fs.writeFileSync(SUPPORT_FILE, '[]', 'utf8');
    return JSON.parse(fs.readFileSync(SUPPORT_FILE, 'utf8'));
  } catch {
    return [];
  }
}

function writeSupportFile(items) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SUPPORT_FILE, JSON.stringify(items, null, 2), 'utf8');
  } catch {
    // Ignore read-only fs errors
  }
}

function isAdminUser(user) {
  if (!user) return false;
  return ADMIN_EMAILS.has(String(user.email || '').trim().toLowerCase());
}

async function listSupportItems(user) {
  const admin = isAdminUser(user);
  const pool = await ensureSupportTable();
  if (pool) {
    const res = admin
      ? await pool.query('SELECT * FROM support_items ORDER BY created_at DESC LIMIT 100')
      : await pool.query('SELECT * FROM support_items WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [user.id]);
    return { isAdmin: admin, items: res.rows.map(mapPgRow) };
  }
  const all = readSupportFile().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return {
    isAdmin: admin,
    items: admin ? all : all.filter((i) => i.userId === user.id),
  };
}

async function createSupportItem(item) {
  const pool = await ensureSupportTable();
  if (pool) {
    await pool.query(
      `INSERT INTO support_items (id, user_id, user_name, user_email, type, subject, message, rating, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        item.id,
        item.userId,
        item.userName,
        item.userEmail,
        item.type,
        item.subject,
        item.message,
        item.rating,
        item.status,
        item.createdAt,
      ]
    );
    return item;
  }
  const items = readSupportFile();
  items.unshift(item);
  writeSupportFile(items);
  return item;
}

async function replyToSupportItem(id, replyText) {
  const now = new Date().toISOString();
  const pool = await ensureSupportTable();
  if (pool) {
    const res = await pool.query(
      `UPDATE support_items SET admin_reply = $1, status = 'Replied', replied_at = $2 WHERE id = $3 RETURNING *`,
      [replyText, now, id]
    );
    return res.rows[0] ? mapPgRow(res.rows[0]) : null;
  }
  const items = readSupportFile();
  const idx = items.findIndex((i) => i.id === id);
  if (idx === -1) return null;
  items[idx].adminReply = replyText;
  items[idx].status = 'Replied';
  items[idx].repliedAt = now;
  writeSupportFile(items);
  return items[idx];
}

function registerSupportRoutes(app, requireAuth) {
  app.get('/api/support', async (req, res) => {
    try {
      // Allow optional guest lookup by email before login, or authenticated user/admin
      const authHeader = req.headers.authorization || '';
      if (authHeader.startsWith('Bearer ')) {
        return requireAuth(req, res, async () => {
          const result = await listSupportItems(req.user);
          res.json(result);
        });
      }
      const guestEmail = String(req.query.email || '').trim().toLowerCase();
      if (!guestEmail) {
        return res.json({ isAdmin: false, items: [] });
      }
      const pool = await ensureSupportTable();
      if (pool) {
        const q = await pool.query(
          'SELECT * FROM support_items WHERE LOWER(user_email) = $1 ORDER BY created_at DESC LIMIT 20',
          [guestEmail]
        );
        return res.json({ isAdmin: false, items: q.rows.map(mapPgRow) });
      }
      const all = readSupportFile().filter((i) => String(i.userEmail || '').toLowerCase() === guestEmail);
      return res.json({ isAdmin: false, items: all });
    } catch (err) {
      res.status(500).json({ error: 'Could not load feedback & help items: ' + err.message });
    }
  });

  app.post('/api/support', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const handleCreate = async (userObj) => {
      try {
        const { type, subject, message, rating, guestName, guestEmail } = req.body || {};
        const cleanType = type === 'help' ? 'help' : 'feedback';
        const cleanMsg = String(message || '').trim();
        const cleanSub = String(subject || '').trim();

        const finalName = userObj?.name || String(guestName || '').trim();
        const finalEmail = userObj?.email || userObj?.mobile || String(guestEmail || '').trim().toLowerCase();

        if (!userObj && (!finalName || !finalEmail || !finalEmail.includes('@'))) {
          return res.status(400).json({ error: 'Please enter your name and valid email so we can reply.' });
        }
        if (cleanType === 'help' && !cleanSub) {
          return res.status(400).json({ error: 'Please enter a short subject for your issue.' });
        }
        if (!cleanMsg || cleanMsg.length < 3) {
          return res.status(400).json({ error: 'Please enter your message (at least 3 characters).' });
        }

        const item = {
          id: crypto.randomUUID(),
          userId: userObj?.id || `guest:${finalEmail}`,
          userName: finalName || 'Guest User',
          userEmail: finalEmail,
          type: cleanType,
          subject: cleanSub || (cleanType === 'feedback' ? 'User Feedback' : 'Support Request'),
          message: cleanMsg,
          rating: cleanType === 'feedback' ? Math.max(1, Math.min(5, parseInt(rating, 10) || 5)) : null,
          status: 'Open',
          adminReply: '',
          repliedAt: null,
          createdAt: new Date().toISOString(),
        };

        await createSupportItem(item);
        res.status(201).json({ item });
      } catch (err) {
        res.status(500).json({ error: 'Could not submit: ' + err.message });
      }
    };

    if (authHeader.startsWith('Bearer ')) {
      return requireAuth(req, res, () => handleCreate(req.user));
    }
    return handleCreate(null);
  });

  app.post('/api/support/:id/reply', requireAuth, async (req, res) => {
    try {
      if (!isAdminUser(req.user)) {
        return res.status(403).json({ error: 'Only admin can reply to feedback & help tickets.' });
      }
      const replyText = String(req.body?.reply || '').trim();
      if (!replyText) {
        return res.status(400).json({ error: 'Please enter a reply message.' });
      }
      const updated = await replyToSupportItem(req.params.id, replyText);
      if (!updated) {
        return res.status(404).json({ error: 'Ticket not found.' });
      }
      res.json({ item: updated });
    } catch (err) {
      res.status(500).json({ error: 'Could not save reply: ' + err.message });
    }
  });
}

module.exports = { registerSupportRoutes };
