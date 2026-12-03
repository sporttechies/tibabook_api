// Usage: node scripts/create-admin.js "Full Name" email@example.com "a-strong-password"
require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('../src/db');

(async () => {
  const [name, email, password] = process.argv.slice(2);
  if (!name || !email || !password || password.length < 8) {
    console.error('Usage: node scripts/create-admin.js "Full Name" email "password (8+ chars)"'); process.exit(1);
  }
  const hash = await bcrypt.hash(password, 10);
  await db.query(
    `INSERT INTO users (name,email,password_hash,role) VALUES ($1,lower($2),$3,'admin')
     ON CONFLICT (email) DO UPDATE SET role='admin', password_hash=EXCLUDED.password_hash, name=EXCLUDED.name`,
    [name, email, hash]);
  console.log(`Admin ready: ${email}`); await db.end();
})().catch((e) => { console.error(e); process.exit(1); });
