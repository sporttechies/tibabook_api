const router = require('express').Router();
const db = require('../db');
const { requireAuth } = require('../middleware');
const { getSlots } = require('../lib/slots');
const { sendBookingConfirmation } = require('../lib/email');

const SELECT = `SELECT a.id, a.starts_at, a.ends_at, a.status, a.reason,
  du.name AS doctor_name, d.specialty, pu.name AS patient_name, pu.phone AS patient_phone
  FROM appointments a
  JOIN doctors d ON d.id=a.doctor_id JOIN users du ON du.id=d.user_id
  JOIN users pu ON pu.id=a.patient_id`;

async function notifyBooking(id) {
  try {
    const { rows } = await db.query(
      `SELECT a.starts_at, a.reason, pu.name AS patient_name, pu.email AS patient_email, du.name AS doctor_name, d.specialty
       FROM appointments a JOIN users pu ON pu.id=a.patient_id
       JOIN doctors d ON d.id=a.doctor_id JOIN users du ON du.id=d.user_id WHERE a.id=$1`, [id]);
    const clinic = (await db.query('SELECT name,address,city,phone FROM clinic_info WHERE id=1')).rows[0];
    if (rows[0]) await sendBookingConfirmation({ ...rows[0], clinic });
  } catch (e) { console.error('Booking email failed:', e.message); }
}

router.post('/', requireAuth(['patient']), async (req, res) => {
  const { doctorId, date, startsAt, reason } = req.body || {};
  if (!doctorId || !date || !startsAt) return res.status(400).json({ error: 'Choose a doctor, date and time.' });
  const iso = new Date(startsAt).toISOString();
  const slot = (await getSlots(doctorId, date)).find(s => s.startsAt === iso);
  if (!slot) return res.status(409).json({ error: 'That time is no longer available. Pick another slot.' });
  try {
    const { rows } = await db.query(
      `INSERT INTO appointments (patient_id,doctor_id,starts_at,ends_at,reason)
       VALUES ($1,$2,$3::timestamptz,$3::timestamptz + make_interval(mins => $4::int),$5) RETURNING id`,
      [req.user.id, doctorId, iso, slot.minutes, reason || null]);
    notifyBooking(rows[0].id); // fire and forget
    res.status(201).json({ id: rows[0].id });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'That time was just taken. Pick another slot.' });
    console.error(e); res.status(500).json({ error: 'Could not book the appointment.' });
  }
});

router.get('/mine', requireAuth(['patient']), async (req, res) => {
  const { rows } = await db.query(`${SELECT} WHERE a.patient_id=$1 ORDER BY a.starts_at DESC`, [req.user.id]);
  res.json(rows);
});

router.get('/doctor', requireAuth(['doctor']), async (req, res) => {
  const { rows } = await db.query(`${SELECT} WHERE d.user_id=$1 ORDER BY a.starts_at`, [req.user.id]);
  res.json(rows);
});

router.patch('/:id/cancel', requireAuth(['patient']), async (req, res) => {
  const { rowCount } = await db.query(
    `UPDATE appointments SET status='cancelled' WHERE id=$1 AND patient_id=$2 AND status='booked' AND starts_at>now()`,
    [req.params.id, req.user.id]);
  if (!rowCount) return res.status(404).json({ error: 'This appointment can no longer be cancelled.' });
  res.json({ ok: true });
});

router.patch('/:id/status', requireAuth(['doctor']), async (req, res) => {
  const { status } = req.body || {};
  if (!['completed', 'no_show', 'cancelled'].includes(status)) return res.status(400).json({ error: 'Invalid status.' });
  const { rowCount } = await db.query(
    `UPDATE appointments a SET status=$1 FROM doctors d WHERE a.id=$2 AND d.id=a.doctor_id AND d.user_id=$3`,
    [status, req.params.id, req.user.id]);
  if (!rowCount) return res.status(404).json({ error: 'Appointment not found.' });
  res.json({ ok: true });
});

module.exports = router;
