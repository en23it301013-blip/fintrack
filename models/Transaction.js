const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: ['income', 'expense'], required: true },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    amount: { type: Number, required: true, min: 0.01 },
    category: { type: String, required: true, maxlength: 50 },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    method: { type: String, default: '', maxlength: 30 },
    description: { type: String, default: '', maxlength: 300 },
  },
  { timestamps: { createdAt: true, updatedAt: true } }
);

transactionSchema.index({ userId: 1, date: -1, createdAt: -1 });

transactionSchema.set('toJSON', {
  transform: (doc, ret) => ({
    id: String(ret._id),
    type: ret.type,
    title: ret.title,
    amount: ret.amount,
    category: ret.category,
    date: ret.date,
    method: ret.method || '',
    description: ret.description || '',
    createdAt: ret.createdAt,
  }),
});

module.exports = mongoose.model('Transaction', transactionSchema);
