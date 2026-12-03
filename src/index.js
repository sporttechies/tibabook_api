require('dotenv').config();
const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors({ origin: (process.env.CORS_ORIGIN || 'http://localhost:3000').split(',').map((s) => s.trim()) }));
app.use(express.json());

app.get('/health', (_req, res) => res.json({ ok: true }));
app.use('/clinic', require('./routes/clinic'));
app.use('/auth', require('./routes/auth'));
app.use('/doctors', require('./routes/doctors'));
app.use('/appointments', require('./routes/appointments'));
app.use('/staff', require('./routes/staff'));

app.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((err, _req, res, _next) => { console.error(err); res.status(500).json({ error: 'Something went wrong.' }); });

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`TibaBook API listening on :${port}`));
