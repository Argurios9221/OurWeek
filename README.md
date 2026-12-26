# OurWeek

Mobile-friendly weekly menu and Lidl shopping list.

## Frontend

The current frontend is a static site. Open `index.html` in a browser or run it with the VS Code Live Server extension.

- `logic.js`: weekly menu planning and shopping quantities, without any page code.
- `app.js`, `index.html`, `styles.css`: the interface.

Breakfast is for one person, lunch and dinner are for two. Lunch is a filling dish; dinner is a light one (`mealOf` in `logic.js`: soups, light salads, light meatless dishes and everything tagged `light`) with a side salad (category `side`). They are cooked together 3, 4 or 5 times a week, and no dish lasts more than two days. With three cookings, Sunday's dishes are made on Friday. Breakfast alternates between eggs with bacon, a smoothie and porridge.

Recipes with `trial: true` (found by AI or added for trying) are new until they have been in the menu of an earlier week. Each menu has exactly one new recipe; the rest are known ones. The menu page can replace only the breakfasts, lunches or dinners. The shopping list scales every recipe by its `servings`, so new recipes need a correct serving count.

Each week (keyed by its Monday) is one document in the `weeks` collection: menu, ticks and manually added products. It is shared by all signed-in devices. Changes show at once, are sent as small atomic updates (`api/weeks.js`), and wait in the browser when there is no connection. Open pages refresh every 15 seconds. A replaced menu moves to the week's `history` with its ticks (last 10) and can be restored; swapping one dish or undoing does not add to it.

The brochure is for the coming weekend, so the menu for the following week is made from it automatically when that week is still empty.

### Lidl offers and AI

Every downloaded offer is copied to the `products` collection with its price history (`api/products.js`). The copy is used when the offers site is down.

Menus use the offers valid for the coming weekend. Dishes with discounted main products score higher.

`api/ai-recipes.js` searches the web for new recipes that match the offers. It needs `ANTHROPIC_API_KEY` in the Render environment. Spending is estimated in the `aiusages` collection and new searches stop at `AI_BUDGET_EUR` (default 20, in total). The app shows euro; the API bills in dollars, converted with `USD_PER_EUR` in `api/server.js`. Also set a spend limit in the Claude Console. Every found recipe is saved to the collection automatically. The button appears only when a main brochure product has fewer than two dishes in the collection, or when there are no new recipes left to try.

The background photo is by Jérémy-Günther-Heinz Jähnick, CC BY-SA 3.0; keep the credit in the page footer.

### Tests

Run `npm install` in `api/` once, then `node --test tests/*.test.mjs` from the repository root.

## Recipe API (MongoDB)

The API source is in `api/`. Recipes have a category (`breakfast`, `lunch`, `dinner`), tags, ingredients, instructions, serving count, and source. The UI shows Bulgarian labels. Recipe endpoints require a signed-in household user. Login is rate limited; passwords are stored as bcrypt hashes. Keep `.env` private.

### Local setup

1. Create a MongoDB Atlas cluster and database user. Give the user read/write access only to the `ourweek` database. Add your computer's current IP to the Atlas network access list.
2. In a VS Code terminal, run `cd api` and `npm install`.
3. Copy `.env.example` to `.env`. Put the Atlas connection URI in `MONGODB_URI`; replace `localhost:5173` in `WEB_ORIGIN` with the Live Server origin (usually `http://127.0.0.1:5500,http://localhost:5500`).
4. Generate one bcrypt hash for each household member by running `npm run hash-password` once per person. Put both username/hash pairs in `APP_USERS_JSON`. Generate a random secret of at least 32 characters for `JWT_SECRET`.
5. Run `npm start` in `api/`. In VS Code, open `index.html` with Live Server. The API listens at `http://localhost:3000`; `api-config.js` contains only this public URL.

The MongoDB URI, password hashes, and JWT secret belong only in the ignored local file `api/.env` and in the backend host's secret settings. Never commit them or place them in `api-config.js`.

### Hosting

GitHub Pages serves only the frontend. GitHub Actions cannot run a persistent Node.js API; it can trigger API deployments to Render. The repository includes `render.yaml` for a free Render web service. Render deploys the service after GitHub checks pass when the Blueprint is synced. Render's free service sleeps after 15 minutes without traffic, so its first request after inactivity can be slow.

1. In Render, create a Blueprint from this repository and deploy `ourweek-api`. Enter `MONGODB_URI`, `APP_USERS_JSON`, and `JWT_SECRET` in the Render environment settings. Generate the two bcrypt hashes locally with `npm run hash-password`; never paste passwords into GitHub. Use `https://argurios9221.github.io` for `WEB_ORIGIN`.
2. In Render's API service details, open **Connect → Outbound** and add the listed IP ranges to MongoDB Atlas **Network Access**. Atlas must allow the Render service to connect to the database.
3. Keep the Render Blueprint synced with this repository and set its deploy trigger to **After CI Checks Pass**. The API validation workflow runs on relevant changes; Render deploys after it succeeds.
4. Set the GitHub Actions repository variable `OURWEEK_API_URL` to the API's HTTPS origin (for example, `https://ourweek-api.onrender.com`). This workflow injects it into `api-config.js` when Pages is deployed.
5. Run the `Deploy weekly menu` workflow once from the Actions tab. Later pushes to `main` deploy the frontend; API changes deploy to Render after GitHub checks pass.

The API configuration and MongoDB credentials belong in Render's environment settings, not in GitHub files. Keep `api/.env` local and private.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` publishes the static frontend. GitHub Pages is public. Do not put database credentials or private family data in frontend files.

