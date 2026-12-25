import mongoose from 'mongoose';

const itemSchema = new mongoose.Schema({ id: String, name: String, quantity: String, category: String, offerUrl: String }, { _id: false });
// One document per week, keyed by its Monday. Both phones work on the same document.
export const Week = mongoose.model('Week', new mongoose.Schema({
  _id: String,
  plan: { type: mongoose.Schema.Types.Mixed },
  cooks: Number,
  checked: { type: [String], default: [] },
  items: { type: [itemSchema], default: [] }
}, { timestamps: true, versionKey: false }));

const categories = ['produce', 'meat', 'dairy', 'bakery', 'pantry', 'spices', 'other'];
const text = (value, length) => (typeof value === 'string' ? value.trim().slice(0, length) : '');
export const isMonday = id => /^\d{4}-\d{2}-\d{2}$/.test(id) && !Number.isNaN(Date.parse(id)) && new Date(`${id}T00:00:00Z`).getUTCDay() === 1;

function cleanPlan(plan) {
  if (!Array.isArray(plan) || plan.length !== 7) return null;
  const days = plan.map(day => ({ day: text(day?.day, 20), items: Array.isArray(day?.items) ? day.items.map(item => [text(item?.[0], 20), text(item?.[1], 120)]) : [] }));
  return days.every(day => day.day && day.items.length === 3 && day.items.every(([type, name]) => type && name)) ? days : null;
}

// Every change is a small atomic update, so two people ticking at once never overwrite each other.
export function weekUpdate(op) {
  const id = text(op?.id, 160);
  if (op?.type === 'check' && id) return { filter: {}, update: op.done ? { $addToSet: { checked: id } } : { $pull: { checked: id } } };
  if (op?.type === 'add') {
    const item = { id: text(op.item?.id, 160), name: text(op.item?.name, 200), quantity: text(op.item?.quantity, 80), category: categories.includes(op.item?.category) ? op.item.category : 'other', offerUrl: text(op.item?.offerUrl, 400) };
    if (item.id && item.name) return { filter: { 'items.id': { $ne: item.id } }, update: { $push: { items: item } } };
  }
  if (op?.type === 'remove' && id) return { filter: {}, update: { $pull: { items: { id }, checked: id } } };
  if (op?.type === 'uncheck') return { filter: {}, update: { $set: { checked: [] } } };
  if (op?.type === 'plan') {
    const plan = cleanPlan(op.plan);
    const checked = Array.isArray(op.checked) ? op.checked.map(value => text(value, 160)).filter(Boolean).slice(0, 300) : [];
    // An automatic menu must not replace one the other phone has just made.
    if (plan) return { filter: op.onlyIfEmpty ? { plan: null } : {}, update: { $set: { plan, checked, cooks: [3, 4, 5].includes(op.cooks) ? op.cooks : 4 } } };
  }
  return null;
}

export function registerWeeks(app, requireLogin) {
  app.use('/api/weeks', requireLogin);
  app.get('/api/weeks', async (_req, res, next) => {
    try { res.json(await Week.find().sort({ _id: -1 }).limit(60).lean()); } catch (error) { next(error); }
  });
  app.post('/api/weeks/:id', async (req, res, next) => {
    try {
      const ops = req.body?.ops;
      if (!isMonday(req.params.id) || !Array.isArray(ops) || ops.length > 200) return res.status(400).json({ error: 'Невалидна седмица.' });
      const updates = ops.map(weekUpdate);
      if (updates.includes(null)) return res.status(400).json({ error: 'Невалидна промяна.' });
      const _id = req.params.id;
      if (updates.length) {
        await Week.updateOne({ _id }, { $setOnInsert: { checked: [], items: [] } }, { upsert: true });
        for (const { filter, update } of updates) await Week.updateOne({ _id, ...filter }, update);
      }
      res.json(await Week.findById(_id).lean() || { _id, checked: [], items: [] });
    } catch (error) { next(error); }
  });
}
