const {
  INCOME_CATEGORIES,
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
} = require('../config/constants');

function asString(value) {
  return typeof value === 'string' ? value : '';
}

function isValidCalendarDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (y < 1900 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function normalizeMobile(raw) {
  const digits = asString(raw).trim().replace(/[\s-]/g, '');
  if (/^\+91[6-9]\d{9}$/.test(digits)) return digits.slice(3);
  if (/^0[6-9]\d{9}$/.test(digits)) return digits.slice(1);
  return digits;
}

function validateRegister(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Invalid request body.' };
  }
  const name = asString(body.name).trim();
  const email = asString(body.email).trim().toLowerCase();
  const mobile = normalizeMobile(body.mobile);
  const password = asString(body.password);
  const confirmPassword = asString(body.confirmPassword);

  if (name.length < 2 || name.length > 80) {
    return { error: 'Enter your full name (2 to 80 characters).' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) {
    return { error: 'Enter a valid email.' };
  }
  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return { error: 'Enter a valid 10-digit mobile number.' };
  }
  if (password.length < 8 || password.length > 72 || !/\d/.test(password) || !/[A-Za-z]/.test(password)) {
    return { error: 'Password needs 8 to 72 characters with letters and numbers.' };
  }
  if (password !== confirmPassword) {
    return { error: 'Passwords do not match.' };
  }

  return { data: { name, email, mobile, password } };
}

function validateLogin(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Invalid request body.' };
  }
  const email = asString(body.email).trim().toLowerCase();
  const password = asString(body.password);
  if (!email || !password) {
    return { error: 'Email and password are required.' };
  }
  return { data: { email, password } };
}

function validateTransaction(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Invalid request body.' };
  }

  const type = asString(body.type).trim();
  if (!['income', 'expense'].includes(type)) {
    return { error: 'Invalid transaction type.' };
  }

  const title = asString(body.title).trim();
  if (!title || title.length > 100) {
    return { error: 'Title is required (max 100 characters).' };
  }

  const rawAmount = typeof body.amount === 'number' ? body.amount : Number(asString(body.amount).trim());
  if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 999999999.99) {
    return { error: 'Enter a valid amount between 0.01 and 999,999,999.99.' };
  }
  const amount = Math.round(rawAmount * 100) / 100;
  if (amount <= 0) {
    return { error: 'Amount must be at least 0.01.' };
  }

  const category = asString(body.category).trim();
  const allowedCategories = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  if (!allowedCategories.includes(category)) {
    return { error: 'Choose a valid category.' };
  }

  const date = asString(body.date).trim();
  if (!isValidCalendarDate(date)) {
    return { error: 'Enter a valid calendar date (YYYY-MM-DD).' };
  }

  let method = asString(body.method).trim();
  if (type === 'income') {
    method = '';
  } else if (method && !PAYMENT_METHODS.includes(method)) {
    return { error: 'Choose a valid payment method.' };
  }

  const description = asString(body.description).trim().slice(0, 300);

  return {
    data: {
      type,
      title,
      amount,
      category,
      date,
      method,
      description,
    },
  };
}

function sanitizeCsvCell(value) {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

module.exports = {
  isValidCalendarDate,
  validateRegister,
  validateLogin,
  validateTransaction,
  sanitizeCsvCell,
};
