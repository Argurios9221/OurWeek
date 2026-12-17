# OurWeek

Mobile-friendly weekly menu and Lidl shopping list.

## Frontend

The current frontend is a static site. Open `index.html` in a browser or run it with the VS Code Live Server extension.

## Recipe API (MongoDB)

The API source is in `api/`. Recipes have a category (`breakfast`, `lunch`, `dinner`), tags, ingredients, instructions, serving count, and source. The UI shows Bulgarian labels. Recipe endpoints require a signed-in household user. Login is rate limited; passwords are stored as bcrypt hashes. Keep `.env` private.

### Local setup

1. Create a MongoDB Atlas cluster and database user. Give the user read/write access only to the `ourweek` database. Add your computer's current IP to the Atlas network access list.
2. In a VS Code terminal, run `cd api` and `npm install`.
3. Copy `.env.example` to `.env`. Put the Atlas connection URI in `MONGODB_URI`; replace `localhost:5173` in `WEB_ORIGIN` with the Live Server origin (usually `http://127.0.0.1:5500,http://localhost:5500`).
4. Generate one bcrypt hash for each household member by running `npm run hash-password` once per person. Put both email/hash pairs in `APP_USERS_JSON`. Generate a random secret of at least 32 characters for `JWT_SECRET`.
5. Run `npm start` in `api/`. In VS Code, open `index.html` with Live Server. The API listens at `http://localhost:3000`; `api-config.js` contains only this public URL.

The MongoDB URI, password hashes, and JWT secret belong only in the ignored local file `api/.env` and in the backend host's secret settings. Never commit them or place them in `api-config.js`.

### Hosting

GitHub Pages serves only the frontend. Deploy the API separately to a Node.js host, set the same environment variables there, and change `api-config.js` to the public API URL. Set `WEB_ORIGIN` to the exact Pages origin. Do not deploy the API until its production URL and frontend origin are set correctly.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` publishes the static frontend. GitHub Pages is public. Do not put database credentials or private family data in frontend files.
