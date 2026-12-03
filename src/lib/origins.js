// Turns the CORS_ORIGIN env value (comma-separated) into a Set of allowed origins.
// Tolerates spaces and trailing slashes, and allows both www and non-www for apex domains.
function parseOrigins(value) {
  const allowed = new Set();
  for (const raw of String(value || 'http://localhost:3000').split(',')) {
    const item = raw.trim();
    if (!item) continue;
    let u;
    try { u = new URL(item); } catch { console.warn(`CORS_ORIGIN: ignoring invalid entry "${item}"`); continue; }
    allowed.add(u.origin);
    const host = u.hostname;
    const port = u.port ? `:${u.port}` : '';
    if (host.startsWith('www.')) allowed.add(`${u.protocol}//${host.slice(4)}${port}`);
    else if (host.split('.').length === 2) allowed.add(`${u.protocol}//www.${host}${port}`);
  }
  return allowed;
}
module.exports = { parseOrigins };
