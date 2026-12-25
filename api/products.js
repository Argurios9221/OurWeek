import mongoose from 'mongoose';

const priceSchema = new mongoose.Schema({ price: Number, oldPrice: Number, validFrom: String, validTo: String }, { _id: false });
// Our own copy of every product seen in a brochure, with its price history.
const Product = mongoose.model('Product', new mongoose.Schema({
  _id: String, name: String, category: String, firstSeen: Date, lastSeen: Date,
  offer: { type: mongoose.Schema.Types.Mixed }, prices: { type: [priceSchema], default: [] }
}, { versionKey: false }));

export function productUpdates(offers, now = new Date()) {
  return offers.map(offer => ({
    updateOne: {
      filter: { _id: offer.url },
      update: {
        $setOnInsert: { firstSeen: now }, $set: { name: offer.name, category: offer.category, lastSeen: now, offer },
        $addToSet: { prices: { price: offer.priceValue, oldPrice: offer.oldPriceValue, validFrom: offer.validFrom, validTo: offer.validTo } }
      },
      upsert: true
    }
  }));
}
export async function saveProducts(offers) {
  if (offers.length) await Product.bulkWrite(productUpdates(offers), { ordered: false });
}
export async function savedOffers(from, to) {
  const products = await Product.find({ 'offer.validFrom': { $lte: to }, 'offer.validTo': { $gte: from } }, 'offer').lean();
  return products.map(product => product.offer);
}
export const countProducts = () => Product.estimatedDocumentCount();
