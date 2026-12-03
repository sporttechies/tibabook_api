const db = require('../db');
const TZ = () => process.env.CLINIC_TZ_OFFSET || '+03:00';

// Returns open slots for a doctor on a YYYY-MM-DD date (clinic local date).
async function getSlots(doctorId, date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const { rows: windows } = await db.query(
    `SELECT to_char(start_time,'HH24:MI') s, to_char(end_time,'HH24:MI') e, slot_minutes m
     FROM availability WHERE doctor_id=$1 AND weekday=$2 ORDER BY start_time`, [doctorId, weekday]);
  if (!windows.length) return [];

  const dayStart = new Date(`${date}T00:00:00${TZ()}`);
  const dayEnd = new Date(dayStart.getTime() + 86400000);
  const { rows: booked } = await db.query(
    `SELECT starts_at FROM appointments WHERE doctor_id=$1 AND status<>'cancelled' AND starts_at>=$2 AND starts_at<$3`,
    [doctorId, dayStart, dayEnd]);
  const taken = new Set(booked.map(b => new Date(b.starts_at).toISOString()));

  const out = [];
  const now = Date.now();
  for (const w of windows) {
    const end = new Date(`${date}T${w.e}:00${TZ()}`).getTime();
    for (let t = new Date(`${date}T${w.s}:00${TZ()}`).getTime(); t + w.m * 60000 <= end; t += w.m * 60000) {
      const iso = new Date(t).toISOString();
      if (t > now && !taken.has(iso)) out.push({ startsAt: iso, minutes: w.m });
    }
  }
  return out;
}

module.exports = { getSlots };
