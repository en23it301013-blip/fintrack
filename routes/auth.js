const express = require('express');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { validateRegister, validateLogin } = require('../utils/validators');

function createAuthRouter({ store, getJwtSecret, authMiddleware, enableRateLimit = true }) {
  const router = express.Router();

  const authLimiter = enableRateLimit
    ? rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 25,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: 'Too many authentication attempts. Please wait 15 minutes and try again.' },
      })
    : (req, res, next) => next();

  const signToken = (user) =>
    jwt.sign({ id: user.id }, getJwtSecret(), {
      algorithm: 'HS256',
      expiresIn: '7d',
    });

  router.post('/register', authLimiter, async (req, res) => {
    const { error, data } = validateRegister(req.body);
    if (error) return res.status(400).json({ error });

    try {
      const user = await store.createUser(data);
      return res.status(201).json({ message: 'Account created.', user });
    } catch (err) {
      if (err && err.code === 'DUPLICATE_EMAIL') {
        return res.status(409).json({ error: 'This email is already registered.' });
      }
      throw err;
    }
  });

  router.post('/login', authLimiter, async (req, res) => {
    const { error, data } = validateLogin(req.body);
    if (error) return res.status(400).json({ error });

    const userRecord = await store.findUserByEmail(data.email);
    if (!userRecord) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const matched = await store.verifyPassword(userRecord, data.password);
    if (!matched) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = {
      id: userRecord.id,
      name: userRecord.name,
      email: userRecord.email,
      mobile: userRecord.mobile,
    };

    return res.json({
      token: signToken(user),
      user,
    });
  });

  router.get('/me', authMiddleware, async (req, res) => {
    return res.json({ user: req.user });
  });

  return router;
}

module.exports = createAuthRouter;
