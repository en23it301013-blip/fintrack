require('dotenv').config();
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const rateLimit = require('express-rate-limit');

const { createStore } = require('./services/store');
const createAuthMiddleware = require('./middleware/auth');
const createAuthRouter = require('./routes/auth');
const createTransactionsRouter = require('./routes/transactions');

function resolveConfig(overrides = {}) {
  const env = { ...process.env, ...overrides };
  const nodeEnv = env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';

  let jwtSecret = env.JWT_SECRET || '';
  if (!jwtSecret || jwtSecret.length < 32 || jwtSecret.startsWith('replace-me')) {
    if (isProd) {
      throw new Error('JWT_SECRET must be set to at least 32 random characters in production.');
    }
    jwtSecret = crypto.randomBytes(48).toString('hex');
    if (nodeEnv !== 'test') {
      console.warn('Warning: JWT_SECRET not configured; generated a temporary secret for this dev session.');
    }
  }

  const mongoUri = (env.MONGODB_URI || '').trim();
  const useLocalDb = env.USE_LOCAL_DB === 'true';
  if (!mongoUri && isProd && !useLocalDb) {
    throw new Error('MONGODB_URI is required in production (or set USE_LOCAL_DB=true if using persistent disk storage).');
  }

  const corsOrigins = (env.CORS_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const rawPort = env.PORT;
  const parsedPort = rawPort !== undefined && rawPort !== '' ? Number(rawPort) : 3000;

  return {
    port: Number.isInteger(parsedPort) && parsedPort >= 0 ? parsedPort : 3000,
    nodeEnv,
    isProd,
    jwtSecret,
    mongoUri,
    dataFile: env.DATA_FILE || './data/db.json',
    corsOrigins,
    enableRateLimit: env.DISABLE_RATE_LIMIT !== 'true' && nodeEnv !== 'test',
  };
}

function createApp(configOverrides = {}) {
  const cfg = resolveConfig(configOverrides);
  const store = createStore({ mongoUri: cfg.mongoUri, dataFile: cfg.dataFile });
  const getJwtSecret = () => cfg.jwtSecret;
  const authMiddleware = createAuthMiddleware(getJwtSecret, store);

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
    })
  );

  if (cfg.corsOrigins.length > 0) {
    app.use(
      cors({
        origin: cfg.corsOrigins,
        methods: ['GET', 'POST', 'PUT', 'DELETE'],
        allowedHeaders: ['Content-Type', 'Authorization'],
      })
    );
  }

  app.use(compression());
  app.use(express.json({ limit: '50kb' }));

  if (cfg.nodeEnv !== 'test') {
    app.use((req, res, next) => {
      const start = Date.now();
      res.on('finish', () => {
        if (req.path.startsWith('/api')) {
          const ms = Date.now() - start;
          console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms}ms)`);
        }
      });
      next();
    });
  }

  if (cfg.enableRateLimit) {
    app.use(
      '/api',
      rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 300,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: 'Too many requests. Please slow down.' },
      })
    );
  }

  app.get('/api/health', (req, res) => {
    const db = store.health();
    const status = db.ok ? 200 : 503;
    return res.status(status).json({
      ok: db.ok,
      mode: db.mode,
      dbState: db.dbState,
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.use(
    '/api/auth',
    createAuthRouter({
      store,
      getJwtSecret,
      authMiddleware,
      enableRateLimit: cfg.enableRateLimit,
    })
  );

  app.use(
    '/api/transactions',
    createTransactionsRouter({
      store,
      authMiddleware,
    })
  );

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  const publicDir = path.join(__dirname, 'public');
  app.use(express.static(publicDir, { maxAge: cfg.isProd ? '1h' : 0 }));
  app.get('/{*splat}', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use((err, req, res, next) => {
    if (err && err.code === 11000) {
      return res.status(409).json({ error: 'This email is already registered.' });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON.' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request payload is too large.' });
    }
    if (err && err.name === 'ValidationError') {
      return res.status(400).json({ error: err.message || 'Validation failed.' });
    }
    if (err && err.name === 'CastError') {
      return res.status(400).json({ error: 'Invalid identifier.' });
    }
    console.error(err);
    return res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return { app, store, config: cfg };
}

async function startServer(configOverrides = {}) {
  const { app, store, config } = createApp(configOverrides);
  await store.init();

  const server = await new Promise((resolve) => {
    const srv = app.listen(config.port, () => {
      if (config.nodeEnv !== 'test') {
        console.log(`Expense Tracker running on http://localhost:${config.port} (storage: ${store.mode})`);
      }
      resolve(srv);
    });
  });

  const shutdown = async (signal) => {
    console.log(`\nReceived ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      try {
        await store.close();
      } finally {
        process.exit(0);
      }
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  if (config.nodeEnv !== 'test') {
    process.once('SIGTERM', () => shutdown('SIGTERM'));
    process.once('SIGINT', () => shutdown('SIGINT'));
  }

  return { app, server, store, config };
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start Expense Tracker:', err.message);
    process.exit(1);
  });
}

module.exports = { createApp, startServer, resolveConfig };
