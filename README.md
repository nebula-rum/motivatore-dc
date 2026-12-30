# Allenamento

A private site for training, weight, ride maps and recipes, fed by Garmin Connect. The interface is in Italian.

- `web/`: the website (Vite, plain TypeScript). Without the `VITE_*` addresses, or with `?demo`, it shows invented data.
- `functions/`: the API on Neon Functions. It syncs Garmin twice a day, keeps the
  Garmin keys encrypted and serves tracks to the signed-in owner.
- `db/schema.sql`: tables and access rules. Safe to run again.
- `neon.ts`: which Neon services the project uses.

## Try it

    npm install
    npm run dev        # demo data
    npm test

## First setup

1. Create a Neon project in Frankfurt (`aws-eu-central-1`), turn on Auth and the Data API, and run `db/schema.sql`.
2. Write the project's addresses in `.github/workflows/` and add the site's address to the trusted domains of Neon Auth.
3. In the repository's settings, choose GitHub Actions as the Pages source.
4. Install the [Neon GitHub integration](https://neon.com/docs/guides/neon-github-integration), which adds the
   `NEON_API_KEY` secret, then run the "Deploy backend" workflow from the Actions tab.
5. Create your account in Neon Auth and keep sign-ups turned off.
6. Sign in and connect Garmin under Impostazioni.

After that, every change on `main` publishes the part it touches. Changes to `db/schema.sql` are run by hand.

## Keys

Each person's Garmin key is checked with Garmin, encrypted by the API and stored in `connections`. The website can see
that a connection exists, never the key. The encryption key is derived from `NEON_API_KEY` when the backend is deployed:
if that key is replaced, connect Garmin again. A Garmin key lasts one year at most, and the site
cannot read its date, so each person types it in the settings. The site shows a notice from two weeks before. Emails go out
too if the person adds their own [Resend](https://resend.com) key, which is stored the same way.

The repository is public: never commit keys, `.env` files or personal data.
