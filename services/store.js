const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const Transaction = require('../models/Transaction');

function applyFilters(items, filters = {}) {
  const type = filters.type || '';
  const category = filters.category || '';
  const q = (filters.q || '').trim().toLowerCase();
  const from = filters.from || '';
  const to = filters.to || '';
  const sort = filters.sort === 'old' ? 'old' : 'new';

  const filtered = items.filter((item) => {
    if (type && item.type !== type) return false;
    if (category && item.category !== category) return false;
    if (from && item.date < from) return false;
    if (to && item.date > to) return false;
    if (q) {
      const hay = `${item.title} ${item.category} ${item.method || ''} ${item.description || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    const cmp = sort === 'old'
      ? a.date.localeCompare(b.date)
      : b.date.localeCompare(a.date);
    if (cmp !== 0) return cmp;
    const at = new Date(a.createdAt || 0).getTime();
    const bt = new Date(b.createdAt || 0).getTime();
    return sort === 'old' ? at - bt : bt - at;
  });

  return filtered;
}

function createLocalStore(dataFile) {
  const isMemory = dataFile === ':memory:';
  const resolvedPath = isMemory ? ':memory:' : path.resolve(dataFile);
  let state = { users: [], transactions: [] };
  let writeChain = Promise.resolve();

  function enqueue(fn) {
    const next = writeChain.then(fn, fn);
    writeChain = next.catch(() => {});
    return next;
  }

  async function persist() {
    if (isMemory) return;
    await fs.promises.mkdir(path.dirname(resolvedPath), { recursive: true });
    const tmpPath = `${resolvedPath}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    await fs.promises.rename(tmpPath, resolvedPath);
  }

  return {
    mode: 'local',

    async init() {
      if (isMemory) {
        state = { users: [], transactions: [] };
        return;
      }
      try {
        const raw = await fs.promises.readFile(resolvedPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.transactions)) {
          state = parsed;
        }
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
        await persist();
      }
    },

    async close() {
      await writeChain;
    },

    health() {
      return { ok: true, mode: 'local', dbState: 'connected' };
    },

    async findUserByEmail(email) {
      const normalized = email.toLowerCase().trim();
      const user = state.users.find((u) => u.email === normalized);
      return user ? { ...user } : null;
    },

    async findUserById(id) {
      const user = state.users.find((u) => u.id === id);
      if (!user) return null;
      return { id: user.id, name: user.name, email: user.email, mobile: user.mobile };
    },

    async verifyPassword(userRecord, plainPassword) {
      return bcrypt.compare(plainPassword, userRecord.passwordHash);
    },

    async createUser({ name, email, mobile, password }) {
      const passwordHash = await bcrypt.hash(password, 12);
      return enqueue(async () => {
        const normalized = email.toLowerCase().trim();
        if (state.users.some((u) => u.email === normalized)) {
          const err = new Error('This email is already registered.');
          err.code = 'DUPLICATE_EMAIL';
          throw err;
        }
        const user = {
          id: crypto.randomUUID(),
          name,
          email: normalized,
          mobile,
          passwordHash,
          createdAt: new Date().toISOString(),
        };
        state.users.push(user);
        await persist();
        return { id: user.id, name: user.name, email: user.email, mobile: user.mobile };
      });
    },

    async listTransactions(userId, filters) {
      const mine = state.transactions
        .filter((t) => t.userId === userId)
        .map(({ userId: _uid, ...rest }) => ({ ...rest }));
      return applyFilters(mine, filters);
    },

    async createTransaction(userId, data) {
      return enqueue(async () => {
        const now = new Date().toISOString();
        const tx = {
          id: crypto.randomUUID(),
          userId,
          type: data.type,
          title: data.title,
          amount: data.amount,
          category: data.category,
          date: data.date,
          method: data.method || '',
          description: data.description || '',
          createdAt: now,
        };
        state.transactions.push(tx);
        await persist();
        const { userId: _uid, ...pub } = tx;
        return pub;
      });
    },

    async updateTransaction(userId, id, data) {
      return enqueue(async () => {
        const idx = state.transactions.findIndex((t) => t.id === id && t.userId === userId);
        if (idx === -1) return null;
        const updated = {
          ...state.transactions[idx],
          type: data.type,
          title: data.title,
          amount: data.amount,
          category: data.category,
          date: data.date,
          method: data.method || '',
          description: data.description || '',
        };
        state.transactions[idx] = updated;
        await persist();
        const { userId: _uid, ...pub } = updated;
        return pub;
      });
    },

    async deleteTransaction(userId, id) {
      return enqueue(async () => {
        const idx = state.transactions.findIndex((t) => t.id === id && t.userId === userId);
        if (idx === -1) return false;
        state.transactions.splice(idx, 1);
        await persist();
        return true;
      });
    },
  };
}

function createMongoStore(mongoUri) {
  const readyStates = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };

  return {
    mode: 'mongodb',

    async init() {
      await mongoose.connect(mongoUri, {
        serverSelectionTimeoutMS: 5000,
      });
    },

    async close() {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    },

    health() {
      const rs = mongoose.connection.readyState;
      return {
        ok: rs === 1,
        mode: 'mongodb',
        dbState: readyStates[rs] || 'unknown',
      };
    },

    async findUserByEmail(email) {
      const doc = await User.findOne({ email: email.toLowerCase().trim() });
      if (!doc) return null;
      return {
        id: String(doc._id),
        name: doc.name,
        email: doc.email,
        mobile: doc.mobile,
        _doc: doc,
      };
    },

    async findUserById(id) {
      if (!mongoose.isValidObjectId(id)) return null;
      const doc = await User.findById(id);
      return doc ? doc.toJSON() : null;
    },

    async verifyPassword(userRecord, plainPassword) {
      return userRecord._doc.matches(plainPassword);
    },

    async createUser({ name, email, mobile, password }) {
      try {
        const doc = await User.create({ name, email, mobile, password });
        return doc.toJSON();
      } catch (err) {
        if (err && err.code === 11000) {
          const dup = new Error('This email is already registered.');
          dup.code = 'DUPLICATE_EMAIL';
          throw dup;
        }
        throw err;
      }
    },

    async listTransactions(userId, filters = {}) {
      const query = { userId };
      if (filters.type) query.type = filters.type;
      if (filters.category) query.category = filters.category;
      if (filters.from || filters.to) {
        query.date = {};
        if (filters.from) query.date.$gte = filters.from;
        if (filters.to) query.date.$lte = filters.to;
      }
      const sortDir = filters.sort === 'old' ? 1 : -1;
      const docs = await Transaction.find(query).sort({ date: sortDir, createdAt: sortDir });
      const items = docs.map((d) => d.toJSON());
      if (filters.q) {
        return applyFilters(items, { q: filters.q, sort: filters.sort });
      }
      return items;
    },

    async createTransaction(userId, data) {
      const doc = await Transaction.create({ ...data, userId });
      return doc.toJSON();
    },

    async updateTransaction(userId, id, data) {
      if (!mongoose.isValidObjectId(id)) return null;
      const doc = await Transaction.findOneAndUpdate(
        { _id: id, userId },
        data,
        { new: true, runValidators: true }
      );
      return doc ? doc.toJSON() : null;
    },

    async deleteTransaction(userId, id) {
      if (!mongoose.isValidObjectId(id)) return false;
      const doc = await Transaction.findOneAndDelete({ _id: id, userId });
      return Boolean(doc);
    },
  };
}

function createStore({ mongoUri, dataFile } = {}) {
  if (mongoUri) {
    return createMongoStore(mongoUri);
  }
  return createLocalStore(dataFile || './data/db.json');
}

module.exports = { createStore };
