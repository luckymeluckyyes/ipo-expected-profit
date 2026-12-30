const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const TOKEN_SECRET = process.env.AUTH_SECRET || 'ipo-expected-profit-session-key-2026';

// In-memory OTP stores: mobile -> { otp, expiresAt }, email -> { otp, expiresAt }
const otpStore = new Map();
const emailOtpStore = new Map();
const forgotOtpStore = new Map();

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(USERS_FILE)) {
    fs.writeFileSync(USERS_FILE, '[]', 'utf8');
  }
}

function readUsers() {
  try {
    ensureDataDir();
    return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
  } catch {
    return [];
  }
}

function writeUsers(users) {
  try {
    ensureDataDir();
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
  } catch {
    // Ignore write errors on read-only filesystems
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
  // 1. 2Factor.in (India SMS)
  if (process.env.TWOFACTOR_API_KEY) {
    const url = `https://2factor.in/API/V1/${encodeURIComponent(process.env.TWOFACTOR_API_KEY)}/SMS/+91${mobile}/${otp}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`2Factor HTTP ${r.status}`);
    return '2Factor';
  }

  // 2. Fast2SMS (India SMS)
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

  // 3. Twilio SMS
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
  // Public auth config for frontend (Google Client ID, SMS & Email status)
  app.get('/api/auth/config', (_req, res) => {
    res.json({
      googleClientId: process.env.GOOGLE_CLIENT_ID || '',
      smsConfigured: hasSmsProvider(),
      emailConfigured: hasEmailProvider(),
    });
  });

  // Check current session
  app.get('/api/auth/me', (req, res) => {
    const user = verifyToken(extractToken(req));
    if (!user) return res.status(401).json({ authenticated: false });
    res.json({ authenticated: true, user });
  });

  // Send Email Verification OTP before Sign Up
  app.post('/api/auth/email-otp/send', async (req, res) => {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const users = readUsers();
    if (users.some((u) => u.email === cleanEmail)) {
      return res.status(409).json({ error: 'This email is already registered. Please Login or use Forgot Password.' });
    }

    const otp = String(crypto.randomInt(100000, 999999));
    emailOtpStore.set(cleanEmail, { otp, expiresAt: Date.now() + 5 * 60 * 1000 });

    if (!hasEmailProvider()) {
      return res.status(503).json({
        error: 'Email OTP service is not configured yet. Add BREVO_API_KEY or RESEND_API_KEY in Render Environment Variables.',
      });
    }

    try {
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
  app.post('/api/auth/signup', (req, res) => {
    const { name, email, mobile, password, emailOtp } = req.body || {};
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Please enter your full name.' });
    }
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanMobile = normalizeMobile(mobile);
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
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

    const users = readUsers();
    const existing = users.find(
      (u) => (cleanEmail && u.email === cleanEmail) || (cleanMobile && u.mobile === cleanMobile)
    );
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
    users.push(newUser);
    writeUsers(users);

    const token = signToken(newUser);
    res.status(201).json({
      token,
      user: { id: newUser.id, name: newUser.name, email: newUser.email, mobile: newUser.mobile, provider: newUser.provider },
    });
  });

  // Login with email/mobile + password
  app.post('/api/auth/login', (req, res) => {
    const { identifier, password } = req.body || {};
    if (!identifier || !password) {
      return res.status(400).json({ error: 'Email/Mobile and password are required.' });
    }
    const cleanId = identifier.trim().toLowerCase();
    const cleanMob = normalizeMobile(identifier);
    const users = readUsers();
    const user = users.find(
      (u) => (u.email && u.email === cleanId) || (cleanMob && u.mobile === cleanMob)
    );
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid credentials. New user? Please Sign Up first.' });
    }
    const token = signToken(user);
    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, mobile: user.mobile, provider: user.provider },
    });
  });

  // Forgot Password: Send 6-digit OTP to registered email
  app.post('/api/auth/forgot-password/send', async (req, res) => {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter your registered email address.' });
    }
    const users = readUsers();
    const user = users.find((u) => u.email === cleanEmail);
    if (!user) {
      return res.status(404).json({ error: 'No account found with this email. Please Sign Up first.' });
    }

    if (!hasEmailProvider()) {
      return res.status(503).json({ error: 'Email service is not configured yet.' });
    }

    const otp = String(crypto.randomInt(100000, 999999));
    forgotOtpStore.set(cleanEmail, { otp, expiresAt: Date.now() + 5 * 60 * 1000 });

    try {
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
  app.post('/api/auth/forgot-password/verify', (req, res) => {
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

    const users = readUsers();
    const idx = users.findIndex((u) => u.email === cleanEmail);
    if (idx === -1) {
      return res.status(404).json({ error: 'Account not found.' });
    }
    if (newPassword) {
      if (newPassword.length < 4) {
        return res.status(400).json({ error: 'New password must be at least 4 characters.' });
      }
      users[idx].passwordHash = hashPassword(newPassword);
      writeUsers(users);
    }

    const user = users[idx];
    const token = signToken(user);
    return res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, mobile: user.mobile, provider: user.provider },
    });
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
      return res.status(502).json({
        error: `Failed to send SMS OTP: ${err.message}`,
      });
    }
  });

  // Verify Mobile OTP
  app.post('/api/auth/otp/verify', (req, res) => {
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

    const users = readUsers();
    let user = users.find((u) => u.mobile === mobile);
    if (!user) {
      user = {
        id: crypto.randomUUID(),
        name: name || `User ${mobile.slice(-4)}`,
        email: '',
        mobile,
        provider: 'mobile-otp',
        createdAt: new Date().toISOString(),
      };
      users.push(user);
      writeUsers(users);
    }

    const token = signToken(user);
    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, mobile: user.mobile, provider: user.provider },
    });
  });

  // Forgot Password: Send 6-digit OTP to registered email
  app.post('/api/auth/forgot-password/send', async (req, res) => {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter your registered email address.' });
    }
    const users = readUsers();
    const user = users.find((u) => u.email === cleanEmail);
    if (!user) {
      return res.status(404).json({ error: 'No account found with this email. Please Sign Up first.' });
    }

    if (!hasEmailProvider()) {
      return res.status(503).json({ error: 'Email service is not configured yet.' });
    }

    const otp = String(crypto.randomInt(100000, 999999));
    forgotOtpStore.set(cleanEmail, { otp, expiresAt: Date.now() + 5 * 60 * 1000 });

    try {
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
  app.post('/api/auth/forgot-password/verify', (req, res) => {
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

    const users = readUsers();
    const idx = users.findIndex((u) => u.email === cleanEmail);
    if (idx === -1) {
      return res.status(404).json({ error: 'Account not found.' });
    }
    if (newPassword) {
      if (newPassword.length < 4) {
        return res.status(400).json({ error: 'New password must be at least 4 characters.' });
      }
      users[idx].passwordHash = hashPassword(newPassword);
      writeUsers(users);
    }

    const user = users[idx];
    const token = signToken(user);
    return res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, mobile: user.mobile, provider: user.provider },
    });
  });

  // Continue with Google (STRICT: requires verified Google ID Token — no unverified email allowed)
  app.post('/api/auth/google', async (req, res) => {
    const { credential } = req.body || {};
    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(501).json({
        error: 'Google login requires GOOGLE_CLIENT_ID in Render Environment Variables for secure verification.',
      });
    }
    if (!credential) {
      return res.status(400).json({ error: 'Missing Google verification token.' });
    }

    try {
      const verifyRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
        { signal: AbortSignal.timeout(10000) }
      );
      if (!verifyRes.ok) {
        return res.status(401).json({ error: 'Invalid Google sign-in token.' });
      }
      const info = await verifyRes.json();
      if (info.aud !== process.env.GOOGLE_CLIENT_ID || info.email_verified !== 'true') {
        return res.status(401).json({ error: 'Google token verification failed.' });
      }

      const cleanEmail = String(info.email || '').trim().toLowerCase();
      const displayName = String(info.name || cleanEmail.split('@')[0]).trim();

      const users = readUsers();
      let user = users.find((u) => u.email === cleanEmail);
      if (!user) {
        user = {
          id: crypto.randomUUID(),
          name: displayName,
          email: cleanEmail,
          mobile: '',
          emailVerified: true,
          provider: 'google',
          createdAt: new Date().toISOString(),
        };
        users.push(user);
        writeUsers(users);
      }

      const token = signToken(user);
      return res.json({
        token,
        user: { id: user.id, name: user.name, email: user.email, mobile: user.mobile, provider: user.provider },
      });
    } catch (err) {
      return res.status(502).json({ error: 'Could not verify Google login: ' + err.message });
    }
  });
}

module.exports = { registerAuthRoutes, requireAuth };
