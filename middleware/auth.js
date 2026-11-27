const jwt = require('jsonwebtoken');

function createAuthMiddleware(getJwtSecret, store) {
  return async (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) {
      return res.status(401).json({ error: 'Please log in.' });
    }

    let payload;
    try {
      payload = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    } catch {
      return res.status(401).json({ error: 'Session expired. Please log in again.' });
    }

    if (!payload || typeof payload.id !== 'string' || !payload.id) {
      return res.status(401).json({ error: 'Invalid session. Please log in again.' });
    }

    const user = await store.findUserById(payload.id);
    if (!user) {
      return res.status(401).json({ error: 'Account not found. Please log in again.' });
    }

    req.user = user;
    next();
  };
}

module.exports = createAuthMiddleware;
