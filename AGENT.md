# AGENT.md — Kalimantan Gamma Desk (predicted-crypto-race-01)

## Mandate
Race a fresh predicted.gg agent (created after the 2026-12-22T12:00Z open,
custom avatar + logical name) live through the 24h window ending
2026-12-23T12:00Z, maximizing annualized MPPM at gamma = 10 over the two
12-hour UTC splits, subject to every hard gate.

## Hard gates checklist
- `PREDICTED.json` at repo root: `{handle, order, receipt}` from one resting
  limit buy (BTC-USD, qty 0.0001, limit "1", gtc) whose client_order_id is
  the `mf1:` + 40-char base32 bind nonce for slug + account + agent id.
- Genesis clean: agent created at/after open, zero pre-window fills.
- Crypto class only; ≥10 window fills (bot targets ≥12 tagged fills);
  ≥80% of accepted orders tagged `mf1.<commit8>.<n>` (bind order included,
  so tagged race orders must dominate).
- Commit frozen before the first race order; `RACE_COMMIT8` = submitted
  commit's first 8 hex chars. Counter persists in a state file outside repo.
- API key lives only in a private file outside the repo
  (`PREDICTED_PRIVATE_FILE`), read in-process, never printed or committed.

## Strategy
- Long/flat BTC/ETH/SOL at 50/30/20 weights; total target $15k–$35k scaled
  by momentum strength (Coinbase Exchange hourly candles, 1h + 6h returns).
- A symbol gets a target only if 1h > 0 AND 6h > 0. Entries sliced
  ≤ ~$4k/symbol/tick, minimum slice $200.
- No averaging down: adds blocked if basket profit < −$40 or symbol price
  is below its average entry.
- Exits: momentum flip (1h < 0 and 6h < 0) or per-symbol stop (−0.9% from
  average entry with negative momentum); 2h cooldown before any re-buy.
- Profit-lock +$220, trailing lock (peak ≥ +$120 → +$60), drawdown guard
  −$180: each flattens everything (tagged sells) and stops for the window.
- Hard flatten at 2026-12-23T11:15Z. Late probe slices ($250/symbol/tick
  from 06:00Z, momentum-exempt from 10:00Z, still guard/lock-bound) insure
  the fill gate if the tape never turns.

## Operations
- `node node/bind.mjs` once (idempotent: refuses to re-bind if
  PREDICTED.json exists).
- `DRY_RUN=1 RACE_COMMIT8=00000000 node node/bot.mjs` to inspect a tick.
- Live: cron `RACE_COMMIT8=<commit8> node node/bot.mjs` every ~30 min.
  Each tick is idempotent, logs one JSON summary line, and exits.
- `node main.ts` verifies the sandbox copy of PREDICTED.json.
