# Expense Tracker

Full-stack expense tracker with a Node.js + Express 5 backend, JWT authentication, bcrypt password hashing, MongoDB (Mongoose) persistence (plus zero-config local file storage for instant local development), and a clean single-file responsive frontend in `public/index.html`.

## Features

- **Authentication**: Register, log in, persistent JWT session (`7d`), password strength meter, bcrypt (`cost 12`) hashing, strict input validation, and auth rate limiting.
- **Transactions**: Add, edit, delete, search, filter by type/category, sort newest/oldest, paginate, and export CSV (with formula-injection protection).
- **Analytics & Dashboard**: Balance, income, expenses, savings metrics, 6-month income vs. expense SVG bar chart, category breakdown donut chart, month-over-month comparison, and light/dark theme toggle.
- **Hardened Backend**: Helmet CSP & security headers, gzip compression, configurable CORS, strict calendar-date & category validation, atomic local DB writes or MongoDB Atlas support, `/api/health` readiness endpoint, and graceful shutdown.

## Project Structure

```
expense-tracker/
├── config/constants.js       # Allowed income/expense categories and payment methods
├── middleware/auth.js        # JWT verification and user lookup middleware
├── models/
│   ├── Transaction.js        # Mongoose Transaction schema & indexes
│   └── User.js               # Mongoose User schema & bcrypt hooks
├── public/index.html         # Frontend UI (Dashboard, Transactions, Analytics, Auth)
├── routes/
│   ├── auth.js               # /api/auth/* endpoints + auth rate limiter
│   └── transactions.js       # /api/transactions/* CRUD, summary, and CSV export
├── services/store.js         # Unified storage adapter (MongoDB or local file store)
├── tests/api.test.js         # Automated end-to-end API & security integration tests
├── utils/validators.js       # Strict request validation and CSV sanitization
├── Dockerfile                # Production container definition
├── render.yaml               # Render Blueprint deployment config
├── .env.example              # Environment variable template
└── server.js                 # Express app, middleware, health check, graceful shutdown
```

## Run Locally

1. Install **Node.js 18+** (Node 20 or 22 recommended).
2. Install dependencies and start:
   ```bash
   npm install
   npm start
   ```
   > In development (`NODE_ENV !== 'production'`), if `MONGODB_URI` is left blank, data is automatically persisted locally to `./data/db.json` so you can test immediately with zero external setup.
3. Open `http://localhost:3000`, create an account, and log in.
4. Run the automated test suite:
   ```bash
   npm test
   ```

To use MongoDB locally or MongoDB Atlas during development:
```bash
cp .env.example .env
# Edit .env and set MONGODB_URI and a 32+ character JWT_SECRET
```
Generate a secure `JWT_SECRET`:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

---

## Deployment Guide

### Step 1: Set Up a Free MongoDB Atlas Database (Recommended for Cloud)

1. Sign up at [mongodb.com/atlas](https://www.mongodb.com/atlas) and create a free **M0** cluster.
2. Under **Database Access**, create a database user with a strong password.
3. Under **Network Access**, add `0.0.0.0/0` (required for dynamic cloud IPs on Render/Railway).
4. Click **Connect > Drivers**, copy your connection string, replace `<password>`, and add the database name before `?`:
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/expense-tracker?retryWrites=true&w=majority`

### Step 2A: Deploy on Render (Free Tier)

1. Push the `expense-tracker` folder to a GitHub repository (`.env` and `data/` are git-ignored).
2. In the [Render Dashboard](https://dashboard.render.com):
   - Either choose **New > Blueprint** and select the repo (uses `render.yaml` automatically), OR
   - Choose **New > Web Service**, select the repo, and set:
     - **Runtime**: Node
     - **Build Command**: `npm install`
     - **Start Command**: `npm start`
     - **Health Check Path**: `/api/health`
3. Add Environment Variables:
   - `NODE_ENV` = `production`
   - `MONGODB_URI` = your MongoDB Atlas connection string
   - `JWT_SECRET` = a 32+ character random hex string (auto-generated if using Blueprint)
4. Deploy. Render provides an HTTPS URL (`https://your-app.onrender.com`).

### Step 2B: Deploy on Railway or Fly.io

1. Connect your GitHub repository (or deploy with `Dockerfile`).
2. Set environment variables: `NODE_ENV=production`, `MONGODB_URI`, and `JWT_SECRET`.
3. Use `npm start` as the start command and `/api/health` as the health check path.

### Step 2C: Deploy on Your Own VPS (Ubuntu + Nginx + PM2) or Docker

**Option 1 — PM2 + Nginx:**
```bash
sudo apt update && sudo apt install -y nodejs npm nginx certbot python3-certbot-nginx
git clone <your-repo-url> && cd expense-tracker
npm ci --omit=dev
cp .env.example .env
# Set NODE_ENV=production, MONGODB_URI (or USE_LOCAL_DB=true), and JWT_SECRET in .env
nano .env
sudo npm i -g pm2
pm2 start server.js --name expense-tracker
pm2 save && pm2 startup
```
Configure Nginx to reverse-proxy port 80/443 to `http://127.0.0.1:3000`, then run:
```bash
sudo certbot --nginx -d yourdomain.com
```

**Option 2 — Docker:**
```bash
docker build -t expense-tracker .
docker run -d --name expense-tracker -p 3000:3000 \
  -e NODE_ENV=production \
  -e MONGODB_URI="mongodb+srv://..." \
  -e JWT_SECRET="your-64-char-secret" \
  --restart unless-stopped \
  expense-tracker
```

---

## API Reference

All `/api/transactions` routes and `/api/auth/me` require `Authorization: Bearer <token>`.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Create account (`name`, `email`, `mobile`, `password`, `confirmPassword`) |
| `POST` | `/api/auth/login` | Authenticate and receive `{ token, user }` |
| `GET` | `/api/auth/me` | Get authenticated user profile |
| `GET` | `/api/transactions` | List user's transactions (optional `?type=&category=&q=&from=&to=&sort=`) |
| `GET` | `/api/transactions/summary` | Get totals and category spending breakdown |
| `GET` | `/api/transactions/export` | Download sanitized CSV export |
| `POST` | `/api/transactions` | Create a transaction |
| `PUT` | `/api/transactions/:id` | Update a transaction |
| `DELETE` | `/api/transactions/:id` | Delete a transaction |
| `GET` | `/api/health` | Service and database health check |
