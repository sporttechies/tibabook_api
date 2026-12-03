const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { sign, requireAuth } = require('../middleware');

const OFFSET = () => process.env.CLINIC_TZ_OFFSET || '+03:00';
const CLINIC_TZ = () => process.env.CLINIC_TIMEZONE || 'Africa/Nairobi';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const STATUSES = ['booked', 'completed', 'cancelled', 'no_show'];
const dayStart = (d) => new Date(`${d}T00:00:00${OFFSET()}`);

async function profile(userId) {
  const { rows } = await db.query(
    `SELECT u.id, u.name, u.email, u.role, d.id AS "doctorId"
     FROM users u LEFT JOIN doctors d ON d.user_id = u.id WHERE u.id = $1`, [userId]);
  return rows[0];
}

// ---- public: staff login ----
router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  const { rows } = await db.query('SELECT * FROM users WHERE email=lower($1)', [email || '']);
  const u = rows[0];
  if (!u || !u.password_hash || !(await bcrypt.compare(password || '', u.password_hash)))
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  if (!['doctor', 'admin'].includes(u.role))
    return res.status(403).json({ error: 'This dashboard is for clinic staff only.' });
  const me = await profile(u.id);
  res.json({ token: sign(me), user: me });
});

// ---- everything below needs a doctor or admin ----
router.use(requireAuth(['doctor', 'admin']), async (req, res, next) => {
  req.me = await profile(req.user.id);
  if (!req.me) return res.status(401).json({ error: 'Sign in to continue.' });
  next();
});
const admin = (req, res, next) => (req.me.role === 'admin' ? next() : res.status(403).json({ error: 'Admins only.' }));
// Doctors are always limited to themselves; admins may pick a doctor or see all.
const scopeDoctor = (req, requested) => (req.me.role === 'doctor' ? req.me.doctorId : requested || null);

router.get('/me', (req, res) => res.json(req.me));

router.get('/stats', async (req, res) => {
  const did = scopeDoctor(req, null);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: CLINIC_TZ() }).format(new Date());
  const start = dayStart(today);
  const end = new Date(start.getTime() + 86400000);
  const month = dayStart(`${today.slice(0, 8)}01`);
  const { rows } = await db.query(
    `SELECT
       count(*) FILTER (WHERE status<>'cancelled' AND starts_at>=$1 AND starts_at<$2) AS today,
       count(*) FILTER (WHERE status='booked' AND starts_at>=now()) AS upcoming,
       count(*) FILTER (WHERE status='completed' AND starts_at>=$3) AS completed_month,
       count(DISTINCT patient_id) AS patients
     FROM appointments WHERE ($4::uuid IS NULL OR doctor_id=$4::uuid)`, [start, end, month, did]);
  const r = rows[0];
  res.json({ today: +r.today, upcoming: +r.upcoming, completed_month: +r.completed_month, patients: +r.patients });
});

router.get('/appointments', async (req, res) => {
  const { from, to, status, doctorId } = req.query;
  const where = []; const params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  const did = scopeDoctor(req, doctorId);
  if (did) add('a.doctor_id = ?::uuid', did);
  if (DATE_RE.test(from || '')) add('a.starts_at >= ?', dayStart(from));
  if (DATE_RE.test(to || '')) add('a.starts_at < ?', new Date(dayStart(to).getTime() + 86400000));
  if (STATUSES.includes(status)) add('a.status = ?', status);
  const { rows } = await db.query(
    `SELECT a.id, a.starts_at, a.ends_at, a.status, a.reason, a.doctor_id,
            du.name AS doctor_name, d.specialty, pu.name AS patient_name, pu.email AS patient_email, pu.phone AS patient_phone
     FROM appointments a
     JOIN doctors d ON d.id=a.doctor_id JOIN users du ON du.id=d.user_id JOIN users pu ON pu.id=a.patient_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.starts_at LIMIT 500`, params);
  res.json(rows);
});

router.patch('/appointments/:id/status', async (req, res) => {
  const { status } = req.body || {};
  if (!['completed', 'no_show', 'cancelled'].includes(status)) return res.status(400).json({ error: 'Invalid status.' });
  const { rowCount } = await db.query(
    `UPDATE appointments SET status=$1 WHERE id=$2 AND ($3::uuid IS NULL OR doctor_id=$3::uuid)`,
    [status, req.params.id, scopeDoctor(req, null)]);
  if (!rowCount) return res.status(404).json({ error: 'Appointment not found.' });
  res.json({ ok: true });
});

// ---- working hours ----
router.get('/availability', async (req, res) => {
  const did = scopeDoctor(req, req.query.doctorId);
  if (!did) return res.status(400).json({ error: 'Choose a doctor.' });
  const { rows } = await db.query(
    `SELECT weekday, to_char(start_time,'HH24:MI') AS start_time, to_char(end_time,'HH24:MI') AS end_time, slot_minutes
     FROM availability WHERE doctor_id=$1 ORDER BY weekday, start_time`, [did]);
  res.json(rows);
});

router.put('/availability', async (req, res) => {
  const did = scopeDoctor(req, (req.body || {}).doctorId);
  const windows = (req.body || {}).windows;
  if (!did) return res.status(400).json({ error: 'Choose a doctor.' });
  if (!Array.isArray(windows)) return res.status(400).json({ error: 'Invalid working hours.' });
  for (const w of windows) {
    const ok = Number.isInteger(w.weekday) && w.weekday >= 0 && w.weekday <= 6 && TIME_RE.test(w.start_time) && TIME_RE.test(w.end_time)
      && w.end_time > w.start_time && Number.isInteger(w.slot_minutes) && w.slot_minutes >= 5 && w.slot_minutes <= 120;
    if (!ok) return res.status(400).json({ error: 'Each block needs a valid day, start before end, and 5-120 minute slots.' });
  }
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM availability WHERE doctor_id=$1', [did]);
    for (const w of windows)
      await client.query('INSERT INTO availability (doctor_id,weekday,start_time,end_time,slot_minutes) VALUES ($1,$2,$3,$4,$5)',
        [did, w.weekday, w.start_time, w.end_time, w.slot_minutes]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) {
    await client.query('ROLLBACK'); console.error(e); res.status(500).json({ error: 'Could not save working hours.' });
  } finally { client.release(); }
});

// ---- admin: doctors ----
router.get('/doctors', admin, async (_req, res) => {
  const { rows } = await db.query(
    `SELECT d.id, d.user_id, u.name, u.email, u.phone, d.specialty, d.bio, d.fee_cents, d.active
     FROM doctors d JOIN users u ON u.id=d.user_id ORDER BY u.name`);
  res.json(rows);
});

router.post('/doctors', admin, async (req, res) => {
  const { name, email, phone, password, specialty, bio, fee_cents } = req.body || {};
  if (!name || !email || !specialty) return res.status(400).json({ error: 'Name, email and specialty are required.' });
  if (!password || password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const u = await client.query(
      `INSERT INTO users (name,email,phone,password_hash,role) VALUES ($1,lower($2),$3,$4,'doctor') RETURNING id`,
      [name.trim(), email.trim(), phone || null, await bcrypt.hash(password, 10)]);
    const d = await client.query(
      'INSERT INTO doctors (user_id,specialty,bio,fee_cents) VALUES ($1,$2,$3,$4) RETURNING id',
      [u.rows[0].id, specialty, bio || null, Math.max(0, parseInt(fee_cents, 10) || 0)]);
    await client.query('COMMIT');
    res.status(201).json({ id: d.rows[0].id });
  } catch (e) {
    await client.query('ROLLBACK');
    if (e.code === '23505') return res.status(409).json({ error: 'An account with this email already exists.' });
    console.error(e); res.status(500).json({ error: 'Could not add the doctor.' });
  } finally { client.release(); }
});

router.patch('/doctors/:id', admin, async (req, res) => {
  const { name, phone, specialty, bio, fee_cents, active, password } = req.body || {};
  if (password && password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  const fee = fee_cents === undefined ? null : Math.max(0, parseInt(fee_cents, 10) || 0);
  const d = await db.query(
    `UPDATE doctors SET specialty=COALESCE($1,specialty), bio=COALESCE($2,bio), fee_cents=COALESCE($3,fee_cents), active=COALESCE($4,active)
     WHERE id=$5 RETURNING user_id`, [specialty ?? null, bio ?? null, fee, typeof active === 'boolean' ? active : null, req.params.id]);
  if (!d.rows[0]) return res.status(404).json({ error: 'Doctor not found.' });
  await db.query(
    `UPDATE users SET name=COALESCE($1,name), phone=COALESCE($2,phone), password_hash=COALESCE($3,password_hash) WHERE id=$4`,
    [name || null, phone || null, password ? await bcrypt.hash(password, 10) : null, d.rows[0].user_id]);
  res.json({ ok: true });
});

// ---- admin: clinic details ----
router.get('/clinic', admin, async (_req, res) => {
  const { rows } = await db.query('SELECT name,address,city,phone FROM clinic_info WHERE id=1');
  res.json(rows[0] || { name: '', address: '', city: '', phone: '' });
});

router.put('/clinic', admin, async (req, res) => {
  const { name, address, city, phone } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Clinic name is required.' });
  await db.query(
    `INSERT INTO clinic_info (id,name,address,city,phone) VALUES (1,$1,$2,$3,$4)
     ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, address=EXCLUDED.address, city=EXCLUDED.city, phone=EXCLUDED.phone`,
    [name, address || null, city || null, phone || null]);
  res.json({ ok: true });
});

module.exports = router;
