import 'dotenv/config';
import mongoose from 'mongoose';
import seedRecipes from '../data/seed-recipes.json' with { type: 'json' };
import recipeDetails from '../data/recipe-details.json' with { type: 'json' };

await mongoose.connect(process.env.MONGODB_URI);

const ingredientSchema = new mongoose.Schema({ name: { type: String, required: true, trim: true, maxlength: 100 }, quantity: { type: String, trim: true, default: '', maxlength: 60 } }, { _id: false });
const recipeSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
  category: { type: String, required: true, enum: ['breakfast', 'lunch', 'dinner', 'side'] },
  tags: { type: [{ type: String, enum: ['vegetarian', 'chicken', 'pork', 'beef', 'sweet', 'salad', 'soup', 'grill', 'fish', 'legumes', 'pasta', 'snack', 'light', 'other'] }], default: [] },
  ingredients: { type: [ingredientSchema], default: [] },
  instructions: { type: [{ type: String, trim: true, maxlength: 1000 }], default: [] },
  servings: { type: Number, default: 2, min: 1, max: 30 },
  source: { type: String, trim: true, default: '', maxlength: 300 },
  trial: { type: Boolean }
}, { timestamps: true, versionKey: false });
recipeSchema.index({ name: 1 }, { unique: true });
const Recipe = mongoose.model('Recipe', recipeSchema);

try {
  const detailsByName = new Map(recipeDetails.map(recipe => [recipe.name, recipe]));
  const operations = seedRecipes.map(recipe => {
    const details = detailsByName.get(recipe.name);
    const enriched = details ? {
      ...recipe,
      ingredients: details.ingredients.map(([name, quantity]) => ({ name, quantity })),
      instructions: details.instructions,
      source: details.source
    } : recipe;
    return ({
    updateOne: {
      filter: { name: recipe.name },
      update: { $setOnInsert: enriched },
      upsert: true,
      runValidators: true
    }
  });
  });
  const result = await Recipe.bulkWrite(operations, { ordered: true });
  console.log(`Seed complete: ${result.upsertedCount} new recipes added; ${result.matchedCount} existing recipes kept.`);
} finally {
  await mongoose.disconnect();
}
