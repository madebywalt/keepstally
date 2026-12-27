# Keeps Tally

Software for running a real estate fund: investors and what they committed, capital in and distributions out, each investor's share, loans, documents, and each building's pro forma next to what it really does.

Website: https://keepstally.com

- **Funds and investors**: classes, commitments, contributions and distributions, each recorded with the document it comes from.
- **Waterfall**: your fund's own classes and steps (preferred return, capital back, splits), worked out to the cent.
- **Buildings**: a pro forma per building (units, expenses, loan, 10-year cash flow, exit) next to the actuals you enter or import.
- **Loans**, **documents** and **emails to investors** (each email goes only when you press Send).
- **Investor portal** on your own address, with sign-in by emailed code. Off for every investor until you turn it on.
- **Download everything** (JSON and spreadsheet) at any time.

Keeps Tally tracks and reports. It doesn't prepare tax documents, give investment advice, or move money.

## What you need

- A free Cloudflare account (Keeps Tally runs on Cloudflare Workers with a D1 database and a KV namespace).
- Node.js 20 or newer.
- A Resend account to send sign-in codes and investor emails.

## Set up

```
git clone <this repository>
cd keepstally
npm install
npx wrangler d1 create keepstally
npx wrangler kv namespace create DOCS
```

1. Put the database id and the KV namespace id from those commands into `wrangler.jsonc`, and fill in every value marked `<...>` (your sending address and your investors' portal address).
2. Add the secrets:

   ```
   npx wrangler secret put OWNER_EMAILS
   npx wrangler secret put RESEND_API_KEY
   ```

   `OWNER_EMAILS` is your own email (or several, comma-separated). On an empty install, the first of these people to sign in becomes the Owner.
3. Create the tables and deploy:

   ```
   npm run setup
   ```

4. Open the address Wrangler prints (or your own, once you add it under `routes` in `wrangler.jsonc`). Enter your email, then the code you receive. You land on Home with a short guide: add your fund, your first investor, your team.

Optional: load made-up sample data to look around (`npm run sample`).

## Sign-in

- **Emailed code** (the default): each person enters their email and gets a one-time code. Add your team in Settings > Team; they get an invite email.
- **Cloudflare Access** (optional, extra lock): put a Cloudflare Access application in front of your app address so only people you allow reach the sign-in page. They still sign in with their emailed code.
- `KEEPS_WATCH` stays `off` when you run Keeps Tally yourself. It is the shared sign-in for the hosted Keeps apps.

## Try it on your computer

```
npm run dev
```

This makes a local database with the sample data and opens the app at http://localhost:8787 without a sign-in (`DEV_NO_AUTH`, honoured only on localhost). To try the real sign-in locally instead, run `npx wrangler dev --var OWNER_EMAILS:you@example.com --var DEV_LOCAL_CODES:on`: the code shows on the sign-in screen, only on localhost.

`npm test` runs the unit tests (the pro forma and waterfall engines, sign-in rules, addresses). The `test/*.sh` files check, on a local database, that one company can never read or change another company's data.

## Data

This repository holds code, the database schema and **made-up sample data only** (`d1/sample.sql`, `public/sample.js`, `samples/`). Your real figures live only in your own database.

## Hosted

Rather not run a server? Hosted Keeps Tally: https://keepstally.com

## License

AGPL-3.0. Copyright 2026 Swamp Kitten LLC. See LICENSE and NOTICE.
