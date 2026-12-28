# Allenamento

A private site for training, weight and ride maps, fed by Garmin Connect. The interface is in Italian.

- `web/`: the website (Vite, plain TypeScript). Without the `VITE_*` addresses, or with `?demo`, it shows invented data.
- `functions/`: the API on Neon Functions. It syncs Garmin twice a day and serves tracks to the signed-in owner.
- `db/schema.sql`: tables and access rules. Safe to run again.
- `neon.ts`: which Neon services the project uses.

## Try it

    npm install
    npm run dev        # demo data
    npm test

## First setup

1. Create a Neon project in Frankfurt (`aws-eu-central-1`), then link this folder with `npx neon link`.
2. Turn on Auth and the Data API, then run `db/schema.sql` in the Neon SQL editor.
3. Put the website addresses in `web/.env.local` (see `.env.example`), run `npm run dev` and create your account.
4. Turn off new sign-ups in Neon's Auth settings: the site is for one person.
5. Create a [Garmin personal key](https://connect.garmin.com/app/settings/personalApiToken).
6. Copy `.env.example` to `.env.production`, fill in the backend part, and run `npm run deploy:backend`.

The Garmin key lasts one year at most. When it expires the site says so: create a new one and repeat step 6.

## Publishing

Set the three `VITE_*` addresses as repository variables, choose GitHub Actions as the Pages source, add the
site's address to `ALLOWED_ORIGINS` and to the trusted domains in Neon Auth, then run the "Publish website" workflow.
The code holds no personal data or keys. Keep it that way before making the repository public.
