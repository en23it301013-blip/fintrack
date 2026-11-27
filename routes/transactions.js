const express = require('express');
const { validateTransaction, isValidCalendarDate, sanitizeCsvCell } = require('../utils/validators');

function createTransactionsRouter({ store, authMiddleware }) {
  const router = express.Router();

  router.use(authMiddleware);

  function parseFilters(query = {}) {
    const filters = {};
    if (query.type === 'income' || query.type === 'expense') filters.type = query.type;
    if (typeof query.category === 'string' && query.category.trim()) {
      filters.category = query.category.trim().slice(0, 50);
    }
    if (typeof query.q === 'string' && query.q.trim()) {
      filters.q = query.q.trim().slice(0, 100);
    }
    if (typeof query.from === 'string' && isValidCalendarDate(query.from)) {
      filters.from = query.from;
    }
    if (typeof query.to === 'string' && isValidCalendarDate(query.to)) {
      filters.to = query.to;
    }
    filters.sort = query.sort === 'old' ? 'old' : 'new';
    return filters;
  }

  router.get('/', async (req, res) => {
    const filters = parseFilters(req.query);
    const items = await store.listTransactions(req.user.id, filters);
    return res.json(items);
  });

  router.get('/summary', async (req, res) => {
    const items = await store.listTransactions(req.user.id);
    let totalIncome = 0;
    let totalExpense = 0;
    const byCategory = {};

    for (const tx of items) {
      if (tx.type === 'income') {
        totalIncome += tx.amount;
      } else {
        totalExpense += tx.amount;
        byCategory[tx.category] = Math.round(((byCategory[tx.category] || 0) + tx.amount) * 100) / 100;
      }
    }

    totalIncome = Math.round(totalIncome * 100) / 100;
    totalExpense = Math.round(totalExpense * 100) / 100;
    const balance = Math.round((totalIncome - totalExpense) * 100) / 100;

    return res.json({
      totalIncome,
      totalExpense,
      balance,
      count: items.length,
      byCategory,
    });
  });

  router.get('/export', async (req, res) => {
    const filters = parseFilters(req.query);
    const items = await store.listTransactions(req.user.id, filters);
    const header = ['Date', 'Type', 'Title', 'Category', 'Method', 'Amount', 'Description']
      .map(sanitizeCsvCell)
      .join(',');
    const rows = items.map((t) =>
      [t.date, t.type, t.title, t.category, t.method || '', t.amount, t.description || '']
        .map(sanitizeCsvCell)
        .join(',')
    );
    const csv = [header, ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="transactions.csv"');
    return res.send(csv);
  });

  router.post('/', async (req, res) => {
    const { error, data } = validateTransaction(req.body);
    if (error) return res.status(400).json({ error });

    const created = await store.createTransaction(req.user.id, data);
    return res.status(201).json(created);
  });

  router.put('/:id', async (req, res) => {
    const { error, data } = validateTransaction(req.body);
    if (error) return res.status(400).json({ error });

    const updated = await store.updateTransaction(req.user.id, req.params.id, data);
    if (!updated) return res.status(404).json({ error: 'Transaction not found.' });
    return res.json(updated);
  });

  router.delete('/:id', async (req, res) => {
    const deleted = await store.deleteTransaction(req.user.id, req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Transaction not found.' });
    return res.json({ ok: true });
  });

  return router;
}

module.exports = createTransactionsRouter;
