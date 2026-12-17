import 'dotenv/config';
import mongoose from 'mongoose';
import recipeDetails from '../data/recipe-details.json' with { type: 'json' };

await mongoose.connect(process.env.MONGODB_URI);
const Recipe = mongoose.model('Recipe', new mongoose.Schema({
  name: { type: String, required: true },
  ingredients: [{ name: String, quantity: String }],
  instructions: [String],
  source: String
}, { timestamps: true, versionKey: false }));

try {
  let modified = 0;
  const missing = [];
  for (const recipe of recipeDetails) {
    const result = await Recipe.updateOne(
      { name: recipe.name },
      { $set: {
        ingredients: recipe.ingredients.map(([name, quantity]) => ({ name, quantity })),
        instructions: recipe.instructions,
        source: recipe.source
      } },
      { runValidators: true }
    );
    if (!result.matchedCount) missing.push(recipe.name);
    else modified += result.modifiedCount;
  }
  console.log(`Recipe details updated: ${modified}; not found: ${missing.length}.`);
  if (missing.length) console.log(`Missing names: ${missing.join(', ')}`);
} finally {
  await mongoose.disconnect();
}
