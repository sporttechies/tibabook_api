const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { OAuth2Client } = require('google-auth-library');
const db = require('../db');
const { sign, requireAuth } = require('../middleware');
const { sendWelcome } = require('../lib/email');

const google = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

router.post('/register', async (req, res) => {
  const { name, email, phone, password } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  try {
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await db.query(
      `INSERT INTO users (name,email,phone,password_hash) VALUES ($1,lower($2),$3,$4) RETURNING id,name,email,role`,
      [name.trim(), email.trim(), phone || null, hash]);
    sendWelcome(rows[0]); // fire and forget; failures are logged, never block sign-up
    res.status(201).json({ token: sign(rows[0]), user: rows[0] });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'An account with this email already exists.' });
    console.error(e); res.status(500).json({ error: 'Could not create the account.' });
  }
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  const { rows } = await db.query('SELECT * FROM users WHERE email=lower($1)', [email || '']);
  const u = rows[0];
  if (u && !u.password_hash) return res.status(401).json({ error: 'This account uses Google. Choose "Continue with Google".' });
  if (!u || !(await bcrypt.compare(password || '', u.password_hash)))
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  const user = { id: u.id, name: u.name, email: u.email, role: u.role };
  res.json({ token: sign(user), user });
});

// Receives the ID token ("credential") from Google's sign-in button and verifies it.
router.post('/google', async (req, res) => {
  const { credential } = req.body || {};
  if (!credential) return res.status(400).json({ error: 'Missing Google credential.' });
  let p;
  try {
    const ticket = await google.verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID });
    p = ticket.getPayload();
  } catch {
    return res.status(401).json({ error: 'Google sign-in could not be verified. Try again.' });
  }
  if (!p.email || !p.email_verified) return res.status(401).json({ error: 'Your Google email is not verified.' });

  try {
    let { rows } = await db.query('SELECT * FROM users WHERE google_id=$1 OR email=lower($2) LIMIT 1', [p.sub, p.email]);
    let u = rows[0];
    let isNew = false;
    if (!u) {
      ({ rows } = await db.query(
        `INSERT INTO users (name,email,google_id) VALUES ($1,lower($2),$3) RETURNING *`,
        [p.name || p.email.split('@')[0], p.email, p.sub]));
      u = rows[0]; isNew = true;
    } else if (!u.google_id) {
      await db.query('UPDATE users SET google_id=$1 WHERE id=$2', [p.sub, u.id]); // link existing email account
    }
    const user = { id: u.id, name: u.name, email: u.email, role: u.role };
    if (isNew) sendWelcome(user);
    res.json({ token: sign(user), user });
  } catch (e) {
    console.error(e); res.status(500).json({ error: 'Could not sign you in with Google.' });
  }
});

router.get('/me', requireAuth(), async (req, res) => {
  const { rows } = await db.query('SELECT id,name,email,phone,role FROM users WHERE id=$1', [req.user.id]);
  res.json(rows[0]);
});

module.exports = router;
