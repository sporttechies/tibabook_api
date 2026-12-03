const router = require('express').Router();
const db = require('../db');

router.get('/', async (_req, res) => {
  const { rows } = await db.query('SELECT name, address, city, phone FROM clinic_info WHERE id=1');
  res.json(rows[0] || null);
});

module.exports = router;
