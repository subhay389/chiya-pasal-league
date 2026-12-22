# Chiya Pasal league

Adds monthly promotion and relegation to an FPL classic mini league.

- Teams are ranked on the points they score in each FPL month, after 4-point transfer hits.
- After the first month the bottom 3 drop into the Chiya Pasal Championship.
- After every later month the last team in Chiya Pasal swaps with the first in the Championship.
- Ties are settled head to head: 1 point for each gameweek of the month a team wins, after hits.
  Then fewer points lost to hits, the higher overall total, and the better latest gameweek.
  `tieDecisions` can settle a tie that is level before the latest gameweek is compared.

League id, swap sizes and tie decisions are in [`lib/rules.ts`](lib/rules.ts). Changing them replays
the season from August on the next sync.

## How it runs

Next.js on Vercel with a Neon Postgres database. A page visit refreshes scores from FPL when they
are over 5 minutes old, and a daily cron job does the same through `/api/sync`. Once FPL confirms
every gameweek of a month, that month's table is saved and no longer changes.

## Run it locally

Needs Node 22.18 or later.

```sh
npm install
cp .env.example .env.local   # add a DATABASE_URL
npm run db:setup
npm run dev
```

`npm test` checks the rules, including a replay of the real 2026/27 season to December.
