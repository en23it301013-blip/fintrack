const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('../server');

let server;
let baseUrl;

async function req(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, json, text };
}

describe('Expense Tracker API & Frontend Integration Tests', () => {
  before(async () => {
    const started = await startServer({
      PORT: '0',
      NODE_ENV: 'test',
      JWT_SECRET: 'test-secret-that-is-definitely-longer-than-32-chars',
      MONGODB_URI: '',
      DATA_FILE: ':memory:',
      DISABLE_RATE_LIMIT: 'true',
    });
    server = started.server;
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('serves health check and frontend HTML with CSP headers', async () => {
    const health = await req('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.json.mode, 'local');

    const home = await fetch(`${baseUrl}/`);
    assert.equal(home.status, 200);
    assert.ok(home.headers.get('content-security-policy'));
    const html = await home.text();
    assert.ok(html.includes('<title>Expense Tracker</title>'));
  });

  it('validates registration rules and prevents duplicate email', async () => {
    const badMobile = await req('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Aarav Sharma',
        email: 'aarav@example.com',
        mobile: '12345',
        password: 'Password1',
        confirmPassword: 'Password1',
      },
    });
    assert.equal(badMobile.status, 400);

    const weakPw = await req('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Aarav Sharma',
        email: 'aarav@example.com',
        mobile: '9876543210',
        password: 'onlyletters',
        confirmPassword: 'onlyletters',
      },
    });
    assert.equal(weakPw.status, 400);

    const nosqlAttempt = await req('/api/auth/register', {
      method: 'POST',
      body: {
        name: { $ne: '' },
        email: 'aarav@example.com',
        mobile: '9876543210',
        password: 'Password1',
        confirmPassword: 'Password1',
      },
    });
    assert.equal(nosqlAttempt.status, 400);

    const created = await req('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Aarav Sharma',
        email: 'Aarav@Example.com',
        mobile: '9876543210',
        password: 'Password1',
        confirmPassword: 'Password1',
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.user.email, 'aarav@example.com');
    assert.equal(created.json.user.password, undefined);
    assert.equal(created.json.user.passwordHash, undefined);

    const dup = await req('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Aarav Duplicate',
        email: 'aarav@example.com',
        mobile: '9876543210',
        password: 'Password1',
        confirmPassword: 'Password1',
      },
    });
    assert.equal(dup.status, 409);
  });

  it('logs in, checks /me, rejects bad tokens, and isolates users', async () => {
    const badLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'aarav@example.com', password: 'WrongPassword1' },
    });
    assert.equal(badLogin.status, 401);

    const loginA = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'aarav@example.com', password: 'Password1' },
    });
    assert.equal(loginA.status, 200);
    assert.ok(loginA.json.token);
    const tokenA = loginA.json.token;

    const me = await req('/api/auth/me', { token: tokenA });
    assert.equal(me.status, 200);
    assert.equal(me.json.user.email, 'aarav@example.com');

    const unauth = await req('/api/transactions');
    assert.equal(unauth.status, 401);

    const tampered = await req('/api/transactions', { token: `${tokenA}tamper` });
    assert.equal(tampered.status, 401);

    // Create a second user B
    await req('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Priya Verma',
        email: 'priya@example.com',
        mobile: '9123456789',
        password: 'Password2',
        confirmPassword: 'Password2',
      },
    });
    const loginB = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'priya@example.com', password: 'Password2' },
    });
    const tokenB = loginB.json.token;

    // Validate bad transaction inputs
    const invalidDate = await req('/api/transactions', {
      method: 'POST',
      token: tokenA,
      body: {
        type: 'expense',
        title: 'Invalid Date',
        amount: 100,
        category: 'Food & Dining',
        date: '2026-02-30',
        method: 'UPI',
      },
    });
    assert.equal(invalidDate.status, 400);

    const invalidCat = await req('/api/transactions', {
      method: 'POST',
      token: tokenA,
      body: {
        type: 'expense',
        title: 'Wrong Category',
        amount: 100,
        category: 'Salary',
        date: '2026-11-26',
        method: 'UPI',
      },
    });
    assert.equal(invalidCat.status, 400);

    // Create income and expense for user A
    const inc = await req('/api/transactions', {
      method: 'POST',
      token: tokenA,
      body: {
        type: 'income',
        title: 'Monthly Salary',
        amount: 50000,
        category: 'Salary',
        date: '2026-11-01',
      },
    });
    assert.equal(inc.status, 201);

    const exp = await req('/api/transactions', {
      method: 'POST',
      token: tokenA,
      body: {
        type: 'expense',
        title: '=CMD|calc',
        amount: 1250.555,
        category: 'Groceries',
        date: '2026-11-15',
        method: 'UPI',
      },
    });
    assert.equal(exp.status, 201);
    assert.equal(exp.json.amount, 1250.56);

    // User B should see 0 transactions and cannot edit/delete User A's transaction
    const listB = await req('/api/transactions', { token: tokenB });
    assert.equal(listB.status, 200);
    assert.equal(listB.json.length, 0);

    const editB = await req(`/api/transactions/${exp.json.id}`, {
      method: 'PUT',
      token: tokenB,
      body: {
        type: 'expense',
        title: 'Hacked',
        amount: 10,
        category: 'Groceries',
        date: '2026-11-15',
        method: 'Cash',
      },
    });
    assert.equal(editB.status, 404);

    const delB = await req(`/api/transactions/${exp.json.id}`, {
      method: 'DELETE',
      token: tokenB,
    });
    assert.equal(delB.status, 404);

    // User A updates, gets summary, exports CSV safely, and deletes
    const editA = await req(`/api/transactions/${exp.json.id}`, {
      method: 'PUT',
      token: tokenA,
      body: {
        type: 'expense',
        title: '=Supermarket',
        amount: 1500,
        category: 'Groceries',
        date: '2026-11-15',
        method: 'UPI',
      },
    });
    assert.equal(editA.status, 200);
    assert.equal(editA.json.amount, 1500);

    const summary = await req('/api/transactions/summary', { token: tokenA });
    assert.equal(summary.status, 200);
    assert.equal(summary.json.totalIncome, 50000);
    assert.equal(summary.json.totalExpense, 1500);
    assert.equal(summary.json.balance, 48500);

    const csv = await req('/api/transactions/export', { token: tokenA });
    assert.equal(csv.status, 200);
    assert.ok(csv.text.includes('"\'=Supermarket"'));

    const delA = await req(`/api/transactions/${exp.json.id}`, {
      method: 'DELETE',
      token: tokenA,
    });
    assert.equal(delA.status, 200);
    assert.equal(delA.json.ok, true);
  });

  it('returns 404 JSON for unknown API paths', async () => {
    const res = await req('/api/does-not-exist');
    assert.equal(res.status, 404);
    assert.equal(res.json.error, 'Not found');
  });
});
