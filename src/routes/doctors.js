const router = require('express').Router();
const db = require('../db');
const { getSlots } = require('../lib/slots');

const SELECT = `SELECT d.id, u.name, d.specialty, d.bio, d.fee_cents
  FROM doctors d JOIN users u ON u.id=d.user_id WHERE d.active`;

router.get('/', async (req, res) => {
  const { q, specialty } = req.query;
  const params = []; let where = '';
  if (q) { params.push(`%${q}%`); where += ` AND (u.name ILIKE $${params.length} OR d.specialty ILIKE $${params.length})`; }
  if (specialty) { params.push(specialty); where += ` AND d.specialty = $${params.length}`; }
  const { rows } = await db.query(`${SELECT}${where} ORDER BY u.name`, params);
  res.json(rows);
});

router.get('/specialties', async (_req, res) => {
  const { rows } = await db.query('SELECT DISTINCT specialty FROM doctors WHERE active ORDER BY 1');
  res.json(rows.map(r => r.specialty));
});

router.get('/:id', async (req, res) => {
  const { rows } = await db.query(`${SELECT} AND d.id=$1`, [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Doctor not found.' });
  res.json(rows[0]);
});

router.get('/:id/slots', async (req, res) => {
  res.json(await getSlots(req.params.id, req.query.date || ''));
});

module.exports = router;
