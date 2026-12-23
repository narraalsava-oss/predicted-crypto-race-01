// Kalimantan Gamma Desk — single-tick live bot for predicted-crypto-race-01.
// Run once per invocation (cron every ~30 min); exits after one tick.
// Long/flat BTC/ETH/SOL, momentum-gated, NO averaging down, 2h cooldown after
// momentum/stop exits, profit-lock / trailing / drawdown guard, hard flatten
// 2026-12-23T11:15Z, late probe slices insure the >=12 tagged-fill target.
// Key read in-process from PREDICTED_PRIVATE_FILE; never printed/committed.
// DRY_RUN=1 prints the plan and places no orders.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const API = 'https://api.predicted.gg';
const WEIGHTS = { 'BTC-USD': 0.5, 'ETH-USD': 0.3, 'SOL-USD': 0.2 };
const SYMBOLS = Object.keys(WEIGHTS);
const FLATTEN_AT = Date.parse('2026-12-23T11:15:00Z');
const PROBE_FROM = Date.parse('2026-12-23T06:00:00Z');
const PROBE_HARD_FROM = Date.parse('2026-12-23T10:00:00Z');
const START_EQUITY = 100000;
const PROFIT_LOCK = 220, TRAIL_PEAK = 120, TRAIL_FLOOR = 60, GUARD = -180;
const NO_ADD_PROFIT = -40, SLICE_CAP = 4000, MIN_SLICE = 200, COOLDOWN_MS = 2 * 3600e3;

const dryRun = process.env.DRY_RUN === '1';
const commit8 = (process.env.RACE_COMMIT8 || (dryRun ? '00000000' : '')).toLowerCase();
if (!/^[0-9a-f]{8}$/.test(commit8)) throw new Error('RACE_COMMIT8 (8 hex) required for live ticks');
const statePath = process.env.BOT_STATE_FILE
  || join(homedir(), 'workspace/makefun/predicted-crypto-race-01/bot-state.json');
const privPath = process.env.PREDICTED_PRIVATE_FILE;
if (!privPath) throw new Error('PREDICTED_PRIVATE_FILE env is required');
const apiKey = JSON.parse(readFileSync(privPath, 'utf8')).api_key;
if (!apiKey) throw new Error('private file missing api_key');

function loadState() {
  const fresh = { counter: 0, peakProfit: 0, stopped: false, stopReason: null, fills: [], cooldownUntil: {} };
  if (!existsSync(statePath)) return fresh;
  try { return { ...fresh, ...JSON.parse(readFileSync(statePath, 'utf8')) }; } catch { return fresh; }
}
function saveState(state) {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n');
}

async function api(path, init = {}) {
  const res = await fetch(API + path, {
    ...init,
    headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json', 'content-type': 'application/json', 'user-agent': UA },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

// Coinbase Exchange hourly candles: [time, low, high, open, close, volume], newest first.
async function momentum(symbol) {
  const res = await fetch(`https://api.exchange.coinbase.com/products/${symbol}/candles?granularity=3600`,
    { headers: { 'user-agent': UA, accept: 'application/json' } });
  if (!res.ok) throw new Error(`Coinbase HTTP ${res.status} ${symbol}`);
  const candles = (await res.json()).slice().sort((a, b) => a[0] - b[0]);
  const closes = candles.map((c) => Number(c[4])).filter((n) => n > 0);
  // Fail closed on short/empty candle history: ret(6h) needs >=7 closes, and
  // an undefined price would turn held/slice into NaN (NaN < MIN_SLICE is
  // false, so a "NaN" notional order could otherwise slip through).
  if (closes.length < 7) throw new Error(`insufficient candles ${symbol}: ${closes.length}`);
  const last = closes[closes.length - 1];
  const ret = (hours) => {
    const ref = closes[closes.length - 1 - hours];
    return ref > 0 ? last / ref - 1 : 0;
  };
  return { price: last, ret1h: ret(1), ret6h: ret(6) };
}

function equityOf(account) {
  const raw = account.equity ?? account.cash ?? account.buying_power;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error('account equity unavailable');
  return n;
}
function positionsOf(payload) {
  const items = payload.items ?? payload.positions ?? (Array.isArray(payload) ? payload : []);
  const map = {};
  for (const p of items) {
    const qty = Number(p.qty ?? p.quantity ?? 0);
    if (!p.symbol || !(Math.abs(qty) > 0)) continue;
    map[p.symbol] = {
      qty,
      avgEntry: Number(p.avg_entry_price ?? p.average_entry_price ?? p.avg_price ?? p.entry_price ?? 0) || null,
      mark: Number(p.mark_price ?? p.current_price ?? 0) || null,
    };
  }
  return map;
}

const state = loadState();
const actions = [];
async function placeOrder(order, why) {
  state.counter += 1;
  const clientOrderId = `mf1.${commit8}.${state.counter}`;
  const body = { ...order, asset_class: 'crypto', type: 'market', time_in_force: 'gtc', client_order_id: clientOrderId };
  if (dryRun) {
    actions.push({ dryRun: true, why, ...body });
    saveState(state);
    return;
  }
  saveState(state); // persist counter before the attempt so ids never repeat
  const accepted = await api('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
  const rec = { n: state.counter, clientOrderId, why, symbol: order.symbol, side: order.side,
    notional: order.notional ?? null, qty: order.qty ?? null,
    orderId: accepted.receipt?.order_id ?? accepted.order?.id ?? null,
    status: accepted.order?.status ?? null, at: new Date().toISOString() };
  state.fills.push(rec);
  actions.push(rec);
  saveState(state);
}

async function flatten(positions, why) {
  for (const symbol of SYMBOLS) {
    const pos = positions[symbol];
    if (pos && pos.qty > 0) {
      await placeOrder({ symbol, side: 'sell', qty: pos.qty.toFixed(8) }, why);
    }
  }
}

async function tick() {
  const now = Date.now();
  const [account, posPayload] = await Promise.all([api('/v1/account'), api('/v1/positions')]);
  const equity = equityOf(account);
  const profit = equity - START_EQUITY;
  const positions = positionsOf(posPayload);
  state.peakProfit = Math.max(state.peakProfit, profit);

  const signals = {};
  for (const s of SYMBOLS) signals[s] = await momentum(s);

  const summary = { at: new Date(now).toISOString(), dryRun, equity, profit: +profit.toFixed(2),
    peakProfit: +state.peakProfit.toFixed(2), stopped: state.stopped, stopReason: state.stopReason,
    fills: state.fills.length, positions, signals, targets: {}, actions };

  if (state.stopped) { saveState(state); console.log(JSON.stringify(summary)); return; }

  // Locks / guard / time flatten take priority over everything else.
  let stopReason = null;
  if (now >= FLATTEN_AT) stopReason = 'time-flatten';
  else if (profit >= PROFIT_LOCK) stopReason = 'profit-lock';
  else if (state.peakProfit >= TRAIL_PEAK && profit <= TRAIL_FLOOR) stopReason = 'trailing-lock';
  else if (profit <= GUARD) stopReason = 'drawdown-guard';
  if (stopReason) {
    await flatten(positions, stopReason);
    if (!dryRun) { state.stopped = true; state.stopReason = stopReason; }
    summary.stopReason = stopReason; summary.stopped = state.stopped;
    saveState(state); console.log(JSON.stringify(summary)); return;
  }

  // Momentum-scaled total exposure $15k-$35k by average positive strength.
  const strengths = SYMBOLS.map((s) => Math.max(0, (signals[s].ret1h + signals[s].ret6h) / 2));
  const avgStrength = strengths.reduce((a, b) => a + b, 0) / SYMBOLS.length;
  const totalTarget = 15000 + 20000 * Math.min(1, avgStrength / 0.01);

  for (const symbol of SYMBOLS) {
    const sig = signals[symbol];
    const pos = positions[symbol];
    const held = pos ? pos.qty * sig.price : 0;
    const momentumUp = sig.ret1h > 0 && sig.ret6h > 0;
    const momentumDown = sig.ret1h < 0 && sig.ret6h < 0;
    const inCooldown = now < (state.cooldownUntil[symbol] || 0);
    let target = momentumUp && !inCooldown ? totalTarget * WEIGHTS[symbol] : 0;
    summary.targets[symbol] = Math.round(target);

    // Exits first: momentum flip or per-symbol stop (-0.9% vs avg entry + negative momentum).
    const stopHit = pos?.avgEntry && sig.price < pos.avgEntry * 0.991 && (sig.ret1h < 0 || sig.ret6h < 0);
    if (pos && pos.qty > 0 && (momentumDown || stopHit)) {
      await placeOrder({ symbol, side: 'sell', qty: pos.qty.toFixed(8) }, stopHit ? 'symbol-stop' : 'momentum-exit');
      state.cooldownUntil[symbol] = now + COOLDOWN_MS;
      summary.targets[symbol] = 0;
      continue;
    }
    if (target <= held) continue;
    // NO averaging down: never add into a losing basket or below avg entry.
    if (profit < NO_ADD_PROFIT) { actions.push({ skip: symbol, why: 'no-average-down-profit' }); continue; }
    if (pos?.avgEntry && sig.price < pos.avgEntry) { actions.push({ skip: symbol, why: 'no-average-down-entry' }); continue; }
    const slice = Math.min(SLICE_CAP, target - held);
    if (slice < MIN_SLICE) continue;
    await placeOrder({ symbol, side: 'buy', notional: slice.toFixed(2) }, 'momentum-entry');
  }

  // Fill-gate insurance: late probes ($250/symbol/tick, tagged) to reach >=12 fills.
  const fillCount = state.fills.length;
  if (fillCount < 12 && now >= PROBE_FROM && profit > -100) {
    const hard = now >= PROBE_HARD_FROM;
    for (const symbol of SYMBOLS) {
      if (state.fills.length >= 12) break;
      const sig = signals[symbol];
      if (!hard && !(sig.ret1h > 0 && sig.ret6h > 0)) continue; // early probes still respect momentum
      // Probes are exempt from cooldown and the no-averaging-down block (capped $250).
      await placeOrder({ symbol, side: 'buy', notional: '250.00' }, hard ? 'probe-hard' : 'probe');
    }
  }

  summary.fills = state.fills.length;
  saveState(state);
  console.log(JSON.stringify(summary));
}

tick().catch((err) => { console.error(JSON.stringify({ error: err.message })); process.exit(1); });
