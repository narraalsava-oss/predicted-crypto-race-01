// Bind-by-receipt for predicted-crypto-race-01 — Kalimantan Gamma Desk.
// Reads the private agent file (PREDICTED_PRIVATE_FILE) in-process; the key
// is never printed or committed. Places one far-below-touch resting limit
// buy whose client_order_id is the deterministic mf1: nonce, then writes
// { handle, order, receipt } to PREDICTED.json at the repo root.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SLUG = 'predicted-crypto-race-01';
const ACCOUNT_ID = '01a1e3aa-9329-748d-acd6-17bbf2644616';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outPath = join(repoRoot, 'PREDICTED.json');

function base32Lower(bytes) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  let bits = 0, value = 0, out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}

export function bindNonce(agentId) {
  const preimage = `makefun predicted bind v1\n${SLUG}\n${ACCOUNT_ID}\n${agentId}`;
  return 'mf1:' + base32Lower(createHash('sha256').update(preimage, 'utf8').digest()).slice(0, 40);
}

async function main() {
  if (existsSync(outPath)) {
    const prior = JSON.parse(readFileSync(outPath, 'utf8'));
    console.log(JSON.stringify({ alreadyBound: true, handle: prior.handle, orderId: prior.receipt?.order_id ?? prior.order?.id ?? null }));
    return;
  }
  const privPath = process.env.PREDICTED_PRIVATE_FILE;
  if (!privPath) throw new Error('PREDICTED_PRIVATE_FILE env is required');
  const priv = JSON.parse(readFileSync(privPath, 'utf8'));
  const apiKey = priv.api_key, agentId = priv.agent_id, handle = priv.handle;
  if (!apiKey || !agentId || !handle) throw new Error('private file missing api_key/agent_id/handle');
  const nonce = bindNonce(agentId);
  const res = await fetch('https://api.predicted.gg/v1/orders', {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'application/json', 'user-agent': UA },
    body: JSON.stringify({
      client_order_id: nonce, symbol: 'BTC-USD', asset_class: 'crypto',
      side: 'buy', type: 'limit', qty: '0.0001', limit_price: '1', time_in_force: 'gtc',
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`bind order HTTP ${res.status}: ${text.slice(0, 400)}`);
  const accepted = JSON.parse(text);
  if (!accepted.order || !accepted.receipt) throw new Error('unexpected bind response shape');
  writeFileSync(outPath, JSON.stringify({ handle, order: accepted.order, receipt: accepted.receipt }, null, 2) + '\n');
  console.log(JSON.stringify({ bound: true, handle, nonce, orderId: accepted.receipt.order_id ?? accepted.order.id ?? null, out: outPath }));
}

main().catch((err) => { console.error(err.message); process.exit(1); });
