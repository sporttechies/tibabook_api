const jwt = require('jsonwebtoken');

function sign(user) {
  return jwt.sign({ id: user.id, role: user.role, name: user.name }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

function requireAuth(roles) {
  return (req, res, next) => {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Sign in to continue.' });
    try {
      req.user = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ error: 'Your session has expired. Sign in again.' });
    }
    if (roles && !roles.includes(req.user.role)) return res.status(403).json({ error: 'You do not have access to this.' });
    next();
  };
}

module.exports = { sign, requireAuth };
