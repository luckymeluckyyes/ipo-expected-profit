const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const DATA_DIR = process.env.USER_DATA_DIR || path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const TOKEN_SECRET = process.env.AUTH_SECRET || 'ipo-expected-profit-session-key-2026';

// In-memory OTP stores: mobile -> { otp, expiresAt }, email -> { otp, expiresAt }
const otpStore = new Map();
const emailOtpStore = new Map();
const forgotOtpStore = new Map();

// Optional PostgreSQL pool (when DATABASE_URL is set on Render/Cloud)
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

async function ensurePgTable() {
  const pool = getPgPool();
  if (!pool) return null;
  if (!pgInitPromise) {
    pgInitPromise = pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE,
        mobile TEXT,
        password_hash TEXT,
        email_verified BOOLEAN DEFAULT TRUE,
        provider TEXT DEFAULT 'details',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        last_login_at TIMESTAMPTZ
      );
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
    `);
  }
  await pgInitPromise;
  return pool;
}

function mapPgRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email || '',
    mobile: row.mobile || '',
    passwordHash: row.password_hash || '',
    emailVerified: row.email_verified,
    provider: row.provider,
    createdAt: row.created_at,
  };
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(USERS_FILE)) {
    fs.writeFileSync(USERS_FILE, '[]', 'utf8');
  }
}

function readUsersFile() {
  try {
    ensureDataDir();
    return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
  } catch {
    return [];
  }
}

function writeUsersFile(users) {
  try {
    ensureDataDir();
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
  } catch {
    // Ignore write errors on read-only filesystems
  }
}

async function findUserByEmail(cleanEmail) {
  const pool = await ensurePgTable();
  if (pool) {
    const res = await pool.query('SELECT * FROM users WHERE email = $1 LIMIT 1', [cleanEmail]);
    return mapPgRow(res.rows[0]);
  }
  return readUsersFile().find((u) => u.email === cleanEmail) || null;
}

async function findUserByEmailOrMobile(cleanEmail, cleanMobile) {
  const pool = await ensurePgTable();
  if (pool) {
    if (cleanEmail && cleanMobile) {
      const res = await pool.query('SELECT * FROM users WHERE email = $1 OR mobile = $2 LIMIT 1', [cleanEmail, cleanMobile]);
      return mapPgRow(res.rows[0]);
    }
    if (cleanEmail) {
      return findUserByEmail(cleanEmail);
    }
    if (cleanMobile) {
      const res = await pool.query('SELECT * FROM users WHERE mobile = $1 LIMIT 1', [cleanMobile]);
      return mapPgRow(res.rows[0]);
    }
    return null;
  }
  return (
    readUsersFile().find(
      (u) => (cleanEmail && u.email === cleanEmail) || (cleanMobile && u.mobile === cleanMobile)
    ) || null
  );
}

async function createUser(user) {
  const pool = await ensurePgTable();
  if (pool) {
    await pool.query(
      `INSERT INTO users (id, name, email, mobile, password_hash, email_verified, provider, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        user.id,
        user.name,
        user.email || null,
        user.mobile || '',
        user.passwordHash || '',
        user.emailVerified ?? true,
        user.provider || 'details',
        user.createdAt || new Date().toISOString(),
      ]
    );
    return user;
  }
  const users = readUsersFile();
  users.push(user);
  writeUsersFile(users);
  return user;
}

async function updateUserPassword(cleanEmail, newPasswordHash) {
  const pool = await ensurePgTable();
  if (pool) {
    await pool.query('UPDATE users SET password_hash = $1 WHERE email = $2', [newPasswordHash, cleanEmail]);
    return;
  }
  const users = readUsersFile();
  const idx = users.findIndex((u) => u.email === cleanEmail);
  if (idx !== -1) {
    users[idx].passwordHash = newPasswordHash;
    writeUsersFile(users);
  }
}

async function touchLastLogin(userId) {
  const now = new Date().toISOString();
  const pool = await ensurePgTable();
  if (pool) {
    await pool.query('UPDATE users SET last_login_at = $1 WHERE id = $2', [now, userId]);
    return;
  }
  const users = readUsersFile();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx !== -1) {
    users[idx].lastLoginAt = now;
    writeUsersFile(users);
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  return keyBuf.length === derived.length && crypto.timingSafeEqual(keyBuf, derived);
}

function signToken(user) {
  const payload = {
    id: user.id,
    name: user.name,
    email: user.email || '',
    mobile: user.mobile || '',
    provider: user.provider,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  const expectedSig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function extractToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  const user = verifyToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required. Please sign up or log in.' });
  }
  req.user = user;
  next();
}

function normalizeMobile(mobile) {
  const digits = String(mobile || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return digits;
}

function hasSmsProvider() {
  return Boolean(
    process.env.TWOFACTOR_API_KEY ||
      process.env.FAST2SMS_API_KEY ||
      (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER)
  );
}

async function sendRealSms(mobile, otp) {
  if (process.env.TWOFACTOR_API_KEY) {
    const url = `https://2factor.in/API/V1/${encodeURIComponent(process.env.TWOFACTOR_API_KEY)}/SMS/+91${mobile}/${otp}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`2Factor HTTP ${r.status}`);
    return '2Factor';
  }
  if (process.env.FAST2SMS_API_KEY) {
    const r = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: process.env.FAST2SMS_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        route: 'otp',
        variables_values: otp,
        numbers: mobile,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`Fast2SMS HTTP ${r.status}`);
    return 'Fast2SMS';
  }
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER) {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
    const params = new URLSearchParams({
      To: `+91${mobile}`,
      From: process.env.TWILIO_FROM_NUMBER,
      Body: `Your IPO Expected Profit verification OTP is ${otp}. Valid for 5 minutes.`,
    });
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`Twilio HTTP ${r.status}`);
    return 'Twilio';
  }
  return null;
}

function hasEmailProvider() {
  return Boolean(process.env.BREVO_API_KEY || process.env.RESEND_API_KEY);
}

async function sendEmailOtp(email, otp) {
  if (process.env.BREVO_API_KEY) {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': process.env.BREVO_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender: {
          name: 'IPO Expected Profit',
          email: process.env.EMAIL_FROM || 'no-reply@ipo-expected-profit.onrender.com',
        },
        to: [{ email }],
        subject: 'Your IPO Expected Profit Verification Code',
        htmlContent: `<p>Your verification code is <strong>${otp}</strong>. It expires in 5 minutes.</p>`,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) {
      const errText = await r.text().catch(() => '');
      throw new Error(`Brevo HTTP ${r.status}${errText ? ': ' + errText : ''}`);
    }
    return 'Brevo';
  }

  if (process.env.RESEND_API_KEY) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'IPO Expected Profit <onboarding@resend.dev>',
        to: [email],
        subject: 'Your IPO Expected Profit Verification Code',
        html: `<p>Your verification code is <strong>${otp}</strong>. It expires in 5 minutes.</p>`,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) {
      let msg = `Resend HTTP ${r.status}`;
      try {
        const j = await r.json();
        if (j?.message) msg = `Resend: ${j.message}`;
      } catch {
        // ignore parse error
      }
      throw new Error(msg);
    }
    return 'Resend';
  }
  return null;
}

function registerAuthRoutes(app) {
  app.get('/api/auth/config', (_req, res) => {
    res.json({
      googleClientId: process.env.GOOGLE_CLIENT_ID || '',
      smsConfigured: hasSmsProvider(),
      emailConfigured: hasEmailProvider(),
      dbConfigured: Boolean(process.env.DATABASE_URL),
    });
  });

  app.get('/api/auth/me', (req, res) => {
    const user = verifyToken(extractToken(req));
    if (!user) return res.status(401).json({ authenticated: false });
    res.json({ authenticated: true, user });
  });

  // Send Email Verification OTP before Sign Up
  app.post('/api/auth/email-otp/send', async (req, res) => {
    try {
      const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      const existing = await findUserByEmail(cleanEmail);
      if (existing) {
        return res.status(409).json({ error: 'This email is already registered. Please Login or use Forgot Password.' });
      }

      const otp = String(crypto.randomInt(100000, 999999));
      emailOtpStore.set(cleanEmail, { otp, expiresAt: Date.now() + 5 * 60 * 1000 });

      if (!hasEmailProvider()) {
        return res.status(503).json({
          error: 'Email OTP service is not configured yet. Add BREVO_API_KEY or RESEND_API_KEY in Render Environment Variables.',
        });
      }

      await sendEmailOtp(cleanEmail, otp);
      return res.json({
        sent: true,
        emailSent: true,
        message: `Verification code sent to ${cleanEmail}. Check your inbox.`,
      });
    } catch (err) {
      return res.status(502).json({ error: `Failed to send verification email: ${err.message}` });
    }
  });

  // Sign up with details (REQUIRES verified email OTP)
  app.post('/api/auth/signup', async (req, res) => {
    try {
      const { name, email, mobile, password, emailOtp } = req.body || {};
      if (!name || name.trim().length < 2) {
        return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
      }
      const cleanEmail = (email || '').trim().toLowerCase();
      const rawMobile = String(mobile || '').trim();
      const cleanMobile = normalizeMobile(rawMobile);
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (rawMobile && cleanMobile.length !== 10) {
        return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
      }
      if (!password || password.length < 4) {
        return res.status(400).json({ error: 'Password must be at least 4 characters.' });
      }

      const otpRecord = emailOtpStore.get(cleanEmail);
      if (!otpRecord || otpRecord.expiresAt < Date.now()) {
        return res.status(400).json({ error: 'Please request a verification code for your email first.' });
      }
      if (otpRecord.otp !== String(emailOtp || '').trim()) {
        return res.status(400).json({ error: 'Invalid email verification code.' });
      }
      emailOtpStore.delete(cleanEmail);

      const existing = await findUserByEmailOrMobile(cleanEmail, cleanMobile);
      if (existing) {
        return res.status(409).json({ error: 'Account already exists. Please use Login.' });
      }

      const newUser = {
        id: crypto.randomUUID(),
        name: name.trim(),
        email: cleanEmail,
        mobile: cleanMobile,
        passwordHash: hashPassword(password),
        emailVerified: true,
        provider: 'details',
        createdAt: new Date().toISOString(),
      };
      await createUser(newUser);

      const token = signToken(newUser);
      return res.status(201).json({
        token,
        user: { id: newUser.id, name: newUser.name, email: newUser.email, mobile: newUser.mobile, provider: newUser.provider },
      });
    } catch (err) {
      return res.status(500).json({ error: 'Signup failed: ' + err.message });
    }
  });

  // Login with email/mobile + password (specific validation for username vs password)
  app.post('/api/auth/login', async (req, res) => {
    try {
      const { identifier, password } = req.body || {};
      const cleanId = String(identifier || '').trim().toLowerCase();
      if (!cleanId) {
        return res.status(400).json({ error: 'Please enter your registered email or mobile number.' });
      }
      if (!password) {
        return res.status(400).json({ error: 'Please enter your password.' });
      }
      const cleanMob = normalizeMobile(cleanId);
      const user = await findUserByEmailOrMobile(cleanId, cleanMob);
      if (!user) {
        return res.status(404).json({
          error: 'No account found with this email or mobile. Please check your username or Sign Up first.',
        });
      }
      if (!verifyPassword(password, user.passwordHash)) {
        return res.status(401).json({
          error: 'Incorrect password. Please try again or use "Forgot password?".',
        });
      }
      await touchLastLogin(user.id);
      const token = signToken(user);
      return res.json({
        token,
        user: { id: user.id, name: user.name, email: user.email, mobile: user.mobile, provider: user.provider },
      });
    } catch (err) {
      return res.status(500).json({ error: 'Login failed: ' + err.message });
    }
  });

  // Forgot Password: Send 6-digit OTP to registered email
  app.post('/api/auth/forgot-password/send', async (req, res) => {
    try {
      const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Please enter your registered email address.' });
      }
      const user = await findUserByEmail(cleanEmail);
      if (!user) {
        return res.status(404).json({ error: 'No account found with this email. Please Sign Up first.' });
      }
      if (!hasEmailProvider()) {
        return res.status(503).json({ error: 'Email service is not configured yet.' });
      }

      const otp = String(crypto.randomInt(100000, 999999));
      forgotOtpStore.set(cleanEmail, { otp, expiresAt: Date.now() + 5 * 60 * 1000 });

      await sendEmailOtp(cleanEmail, otp);
      return res.json({
        sent: true,
        message: `Verification code sent to ${cleanEmail}. Check your inbox.`,
      });
    } catch (err) {
      return res.status(502).json({ error: `Failed to send verification email: ${err.message}` });
    }
  });

  // Forgot Password: Verify OTP, optionally update password, and log user in
  app.post('/api/auth/forgot-password/verify', async (req, res) => {
    try {
      const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
      const otp = String(req.body?.otp || '').trim();
      const newPassword = String(req.body?.newPassword || '');

      const record = forgotOtpStore.get(cleanEmail);
      if (!record || record.expiresAt < Date.now()) {
        return res.status(400).json({ error: 'Verification code expired or not requested. Please resend.' });
      }
      if (record.otp !== otp) {
        return res.status(400).json({ error: 'Incorrect verification code.' });
      }
      forgotOtpStore.delete(cleanEmail);

      const user = await findUserByEmail(cleanEmail);
      if (!user) {
        return res.status(404).json({ error: 'Account not found.' });
      }
      if (newPassword) {
        if (newPassword.length < 4) {
          return res.status(400).json({ error: 'New password must be at least 4 characters.' });
        }
        await updateUserPassword(cleanEmail, hashPassword(newPassword));
      }

      await touchLastLogin(user.id);
      const token = signToken(user);
      return res.json({
        token,
        user: { id: user.id, name: user.name, email: user.email, mobile: user.mobile, provider: user.provider },
      });
    } catch (err) {
      return res.status(500).json({ error: 'Verification failed: ' + err.message });
    }
  });

  // Send Mobile OTP via SMS
  app.post('/api/auth/otp/send', async (req, res) => {
    const mobile = normalizeMobile(req.body?.mobile);
    if (mobile.length !== 10) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
    }
    const otp = String(crypto.randomInt(100000, 999999));
    otpStore.set(mobile, { otp, expiresAt: Date.now() + 5 * 60 * 1000 });

    if (!hasSmsProvider()) {
      return res.status(503).json({
        error: 'SMS OTP service is not configured yet. Add TWOFACTOR_API_KEY, FAST2SMS_API_KEY, or TWILIO_* in Render Environment Variables.',
      });
    }

    try {
      const provider = await sendRealSms(mobile, otp);
      return res.json({
        sent: true,
        smsSent: true,
        message: `OTP sent via SMS (${provider}) to +91 ${mobile}`,
      });
    } catch (err) {
      return res.status(502).json({ error: `Failed to send SMS OTP: ${err.message}` });
    }
  });

  // Verify Mobile OTP
  app.post('/api/auth/otp/verify', async (req, res) => {
    try {
      const mobile = normalizeMobile(req.body?.mobile);
      const otp = String(req.body?.otp || '').trim();
      const name = (req.body?.name || '').trim();

      const record = otpStore.get(mobile);
      if (!record || record.expiresAt < Date.now()) {
        return res.status(400).json({ error: 'OTP expired or not requested. Please resend OTP.' });
      }
      if (record.otp !== otp) {
        return res.status(400).json({ error: 'Incorrect OTP. Please try again.' });
      }
      otpStore.delete(mobile);

      let user = await findUserByEmailOrMobile('', mobile);
      if (!user) {
        user = {
          id: crypto.randomUUID(),
          name: name || `User ${mobile.slice(-4)}`,
          email: '',
          mobile,
          provider: 'mobile-otp',
          createdAt: new Date().toISOString(),
        };
        await createUser(user);
      }

      const token = signToken(user);
      return res.json({
        token,
        user: { id: user.id, name: user.name, email: user.email, mobile: user.mobile, provider: user.provider },
      });
    } catch (err) {
      return res.status(500).json({ error: 'OTP verify failed: ' + err.message });
    }
  });
}

module.exports = { registerAuthRoutes, requireAuth };
