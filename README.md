# HUNCH ($HUNCH) — yes/no markets on Hyperliquid prices, on Elysium

"Will BTC close above 59,800 at 00:00?" New markets every hour (BTC, ETH, HYPE) and every day (BTC/ETH/HYPE ladders of 3 strikes + NVDA, TSLA, AAPL, META, SP500, GOLD HIP-3 perps). Stakes in native HYPE, parimutuel, 2% of the losing pool. Settled at the Hyperliquid mark by the keeper.

- `contracts/src/HunchBook.sol` — book (list/stake/settle/claim, one-sided = refund, anyone can void after 24h). `forge test` (9 tests).
- `public/schedule.js` — round schedule, strikes, fair odds (shared front/keeper). `npm test` (6 tests).
- `src/worker.js` — Cloudflare worker: site, `/api/state`, `/api/history`, keeper (`/api/tick`, also on traffic; GitHub Action pings every minute — account has no cron slot left).
- `scripts/deploy.sh` — deploy HunchBook + arm the keeper (needs go + HYPE on the deployer in `.env`).
- `scripts/set-ca.sh 0x…` — CA in the footer.
