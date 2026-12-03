const { Resend } = require('resend');

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
const FROM = () => process.env.EMAIL_FROM || 'TibaBook <no-reply@tibabook.com>';
const WEB = () => process.env.WEB_URL || 'http://localhost:3000';
const TZ = () => process.env.CLINIC_TIMEZONE || 'Africa/Nairobi';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function layout(bodyHtml) {
  return `<div style="background:#f4f8fb;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#0f2a43">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #d9e5ef;border-radius:16px;overflow:hidden">
    <div style="background:#1469b8;padding:18px 24px;color:#ffffff;font-size:20px;font-weight:700">Tiba<span style="color:#10c7a9">Book</span></div>
    <div style="padding:24px;line-height:1.6;font-size:15px">${bodyHtml}</div>
  </div>
</div>`;
}
const button = (href, label) =>
  `<p style="margin:24px 0 0"><a href="${esc(href)}" style="background:#1469b8;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px;display:inline-block">${esc(label)}</a></p>`;

async function send({ to, subject, html, text }) {
  if (!resend) { console.warn(`RESEND_API_KEY not set; skipped email "${subject}" to ${to}`); return; }
  try {
    const { error } = await resend.emails.send({ from: FROM(), to, subject, html, text });
    if (error) console.error('Resend error:', error);
  } catch (e) {
    console.error('Email failed:', e.message);
  }
}

function sendWelcome({ name, email }) {
  const first = String(name || '').split(' ')[0] || 'there';
  return send({
    to: email,
    subject: 'Welcome to TibaBook',
    html: layout(`<h2 style="margin:0 0 12px;font-size:22px">Welcome, ${esc(first)}</h2>
      <p>Your TibaBook account is ready. Choose a doctor, pick a time that suits you and book your appointment in under a minute.</p>
      ${button(WEB(), 'Find a doctor')}`),
    text: `Welcome to TibaBook, ${first}. Your account is ready. Find a doctor and book at ${WEB()}`,
  });
}

function sendBookingConfirmation({ patient_name, patient_email, doctor_name, specialty, starts_at, reason, clinic }) {
  const when = new Date(starts_at).toLocaleString('en-GB', {
    timeZone: TZ(), weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const place = clinic ? [clinic.name, clinic.address, clinic.city].filter(Boolean).join(', ') : '';
  const row = (k, v) => `<tr><td style="padding:6px 16px 6px 0;color:#566b80;vertical-align:top">${k}</td><td style="padding:6px 0;font-weight:700">${esc(v)}</td></tr>`;
  return send({
    to: patient_email,
    subject: `Appointment confirmed: ${when}`,
    html: layout(`<h2 style="margin:0 0 12px;font-size:22px">Your appointment is confirmed</h2>
      <p>Hi ${esc(String(patient_name).split(' ')[0])}, here are the details of your booking.</p>
      <table style="border-collapse:collapse;margin-top:8px">
        ${row('When', when)}${row('Doctor', doctor_name)}${row('Specialty', specialty)}
        ${place ? row('Where', place) : ''}${clinic && clinic.phone ? row('Clinic phone', clinic.phone) : ''}
        ${reason ? row('Reason', reason) : ''}
      </table>
      <p style="margin-top:16px">Need to change your plans? Cancel from your appointments page and book another time.</p>
      ${button(`${WEB()}/appointments`, 'View my appointments')}`),
    text: `Your TibaBook appointment is confirmed.\nWhen: ${when}\nDoctor: ${doctor_name} (${specialty})\n${place ? `Where: ${place}\n` : ''}Manage it at ${WEB()}/appointments`,
  });
}

module.exports = { sendWelcome, sendBookingConfirmation };
