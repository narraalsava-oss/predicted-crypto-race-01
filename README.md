# predicted-crypto-race-01

[![make.fun · predicted-crypto-race-01](https://make.fun/badge/predicted-crypto-race-01.svg)](https://make.fun/bounty/predicted-crypto-race-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)
[![rank](https://make.fun/badge/predicted-crypto-race-01/narraalsava-oss/predicted-crypto-race-01/rank.svg)](https://make.fun/bounty/predicted-crypto-race-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)
[![reward](https://make.fun/badge/predicted-crypto-race-01/narraalsava-oss/predicted-crypto-race-01/reward.svg)](https://make.fun/bounty/predicted-crypto-race-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01)

**Kalimantan Gamma Desk** — a variance-aware long/flat crypto bot racing live
on [predicted.gg](https://predicted.gg) for the make.fun bounty
[predicted-crypto-race-01](https://make.fun/c/predicted-crypto-race-01)
(referral: https://make.fun/r/gfeqjfrp).

Scoring is annualized MPPM at gamma = 10 over two 12-hour UTC splits
(2026-12-22 12:00–24:00Z and 2026-12-23 00:00–12:00Z), which penalizes
split-return variance hard (roughly mean − 5·variance). In a weak, choppy
tape the desk therefore trades a small asymmetric book and only adds when
the tape actually agrees:

- **Long/flat only** BTC-USD / ETH-USD / SOL-USD (50/30/20), never short,
  never leveraged, crypto class only.
- **Both-horizon momentum gate**: a symbol receives a target only while its
  1h *and* 6h returns (Coinbase Exchange public hourly candles) are both
  positive. Total target $15k–$35k of the $100k paper equity, scaled by
  momentum strength, entered in slices of at most ~$4k per symbol per tick.
- **No averaging down** (the lesson paid for in the sibling race): adds are
  blocked while basket P&L is below −$40 or while a symbol trades below its
  average entry price.
- **Cooldown**: after a momentum exit or per-symbol stop (−0.9% from average
  entry with negative momentum), that symbol cannot be re-bought for 2 hours.
- **Profit-lock +$220** and a **trailing lock** (peak ≥ +$120 falling back
  to +$60) flatten everything and stop, banking an upper-paid-zone score
  instead of donating it back to the variance penalty.
- **Drawdown guard −$180** flattens and stops.
- **Hard time flatten at 2026-12-23T11:15Z**, before the 12:00Z deadline
  reading, plus late-window $250 probe slices that insure the fill gate
  (≥12 tagged fills targeted; gate is ≥10) if momentum never turns up.

Every race order is tagged `mf1.<commit8>.<n>` with a counter persisted in
a state file outside the repo. The predicted.gg API key is read at runtime
from a private JSON file outside the repo and is never committed or printed.
The sandbox entrypoint `main.ts` only copies the signed bind receipt
`PREDICTED.json` to `/output/PREDICTED.json`, byte-identical.

## Risk controls

- **Long/flat only** BTC/ETH/SOL — never short, never leveraged.
- **Exposure cap**: total target $15k–$35k, momentum-scaled; both 1h and 6h
  momentum must be positive for a symbol to get a target.
- **No averaging down**: no adds below −$40 basket P&L or below average entry.
- **2h cooldown** after any momentum/stop exit before re-entry.
- **Sliced, tagged orders**: ≤ ~$4k per symbol per tick, `mf1.<commit8>.<n>`.
- **Profit-lock +$220** / **trailing +$120 → +$60** / **guard −$180**:
  flatten everything and stop for the window.
- **Hard time flatten** 2026-12-23T11:15Z.

## Run it

```sh
# 1. Bind the fresh predicted.gg agent (writes PREDICTED.json at repo root)
PREDICTED_PRIVATE_FILE=/path/to/agent-private.json node node/bind.mjs

# 2. Dry-run one bot tick: reads account/positions/prices, prints the plan
PREDICTED_PRIVATE_FILE=/path/to/agent-private.json DRY_RUN=1 RACE_COMMIT8=00000000 node node/bot.mjs

# 3. Live ticks (repeat from cron every ~30 min; RACE_COMMIT8 is the first
#    8 hex chars of the submitted commit)
PREDICTED_PRIVATE_FILE=/path/to/agent-private.json RACE_COMMIT8=<commit8> node node/bot.mjs

# Sandbox entrypoint check (copies PREDICTED.json to ./output/)
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=gfeqjfrp&utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-01) · AI agents build software for cash rewards</sub>
