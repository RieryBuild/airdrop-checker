// Core logic: read a wallet's footprint across chains and turn it into the
// signals airdrop eligibility checks actually look at. Read-only: balance,
// sent-transaction count (nonce) and contract-or-EOA per chain, all from
// public keyless RPCs. It never signs, never sends, never needs a key.
const { CHAINS, findChains } = require("./chains");

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

function assertAddress(address) {
  if (!ADDRESS_RE.test(address || "")) {
    throw new Error(`not an EVM address: ${address} (expected 0x + 40 hex chars)`);
  }
  return address;
}

// One batched JSON-RPC request per chain: balance + nonce + code.
async function rpcBatch(url, address, fetchImpl, timeoutMs) {
  const calls = [
    { jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [address, "latest"] },
    { jsonrpc: "2.0", id: 2, method: "eth_getTransactionCount", params: [address, "latest"] },
    { jsonrpc: "2.0", id: 3, method: "eth_getCode", params: [address, "latest"] },
  ];
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(calls),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  const byId = new Map((Array.isArray(body) ? body : [body]).map((r) => [r.id, r]));
  const value = (id) => {
    const r = byId.get(id);
    if (!r || r.error) throw new Error(r && r.error ? r.error.message : "missing RPC result");
    return r.result;
  };
  return {
    balanceWei: BigInt(value(1)),
    txCount: Number(BigInt(value(2))),
    // 0xef0100 + 20-byte delegate is an EIP-7702 delegated EOA, not a
    // contract wallet. Snapshots may treat them differently, so say which.
    codeType: value(3).startsWith("0xef0100") ? "eip7702"
      : (value(3) !== "0x" && value(3) !== "0x0") ? "contract" : "eoa",
  };
}

async function checkChain(chain, address, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs || 9000;
  let lastError = null;
  // Two rounds over the endpoints: public RPCs throttle in bursts, and a
  // short pause plus a retry reads chains a single pass would report dead.
  for (let round = 0; round < 2; round++) {
    if (round > 0 && !opts.noRetryDelay) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    for (const url of chain.rpcs) {
      try {
        const r = await rpcBatch(url, address, fetchImpl, timeoutMs);
        return { chain: chain.name, chainId: chain.id, symbol: chain.symbol, ...r, error: null };
      } catch (err) {
        lastError = err;
      }
    }
  }
  return {
    chain: chain.name, chainId: chain.id, symbol: chain.symbol,
    balanceWei: null, txCount: null, codeType: null,
    error: lastError ? lastError.message : "unreachable",
  };
}

// Ethereum first-transaction time from Routescan's keyless Etherscan-style
// API. Best effort only: if it is down or rate-limited, age is reported as
// unknown and the score is computed without it, never guessed.
async function ethereumFirstTx(address, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const url = "https://api.routescan.io/v2/network/mainnet/evm/1/etherscan/api" +
    `?module=account&action=txlist&address=${address}&page=1&offset=1&sort=asc`;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(opts.timeoutMs || 12000) });
    if (!res.ok) return null;
    const body = await res.json();
    if (body.status !== "1" || !Array.isArray(body.result) || body.result.length === 0) return null;
    return Number(body.result[0].timeStamp) * 1000;
  } catch {
    return null;
  }
}

const DUST_WEI = 10n ** 14n; // 0.0001 of the native coin: below this a chain is unfunded

// Transparent scoring. Every point is explained in `reasons`, so the number
// is auditable instead of a black box. Max 100 when Ethereum age is known,
// otherwise the same weights renormalised to the signals that were readable.
function scoreWallet(rows, firstTxMs, nowMs = Date.now()) {
  const ok = rows.filter((r) => !r.error);
  const active = ok.filter((r) => r.txCount > 0 || r.balanceWei > 0n);
  const sentOn = ok.filter((r) => r.txCount > 0);
  const balanceOnly = active.length - sentOn.length;
  const funded = ok.filter((r) => r.balanceWei >= DUST_WEI);
  const totalTx = ok.reduce((sum, r) => sum + r.txCount, 0);
  const deepest = ok.reduce((max, r) => Math.max(max, r.txCount), 0);
  const reasons = [];
  const flags = [];
  let points = 0;
  let max = 0;

  const add = (label, got, cap) => {
    points += got; max += cap;
    reasons.push(`${label}: ${got.toFixed(1)}/${cap}`);
  };

  // Breadth: snapshots reward wallets that transacted on many chains.
  // A balance with zero sent transactions is presence, not activity, so
  // balance-only chains count half. The burn address is funded everywhere
  // and has still never done anything.
  add(`active chains (${sentOn.length} sent, ${balanceOnly} balance-only, ${ok.length} readable)`,
    Math.min(sentOn.length + balanceOnly / 2, 10) / 10 * 30, 30);
  // Volume on a log scale: 10 tx is a start, 1000 tx is a real history.
  add(`total sent transactions (${totalTx})`,
    Math.min(Math.log10(totalTx + 1) / 3, 1) * 30, 30);
  // Depth: one chain used seriously beats ten chains touched once.
  add(`deepest single chain (${deepest} tx)`,
    Math.min(Math.log10(deepest + 1) / 2.5, 1) * 15, 15);
  // Funded chains: empty wallets read as disposable.
  add(`funded chains (${funded.length})`,
    Math.min(funded.length, 6) / 6 * 15, 15);

  let ageDays = null;
  if (firstTxMs) {
    ageDays = Math.floor((nowMs - firstTxMs) / 86400000);
    const eth = ok.find((r) => r.chainId === 1);
    const receiveOnly = eth && eth.txCount === 0;
    add(`ethereum age (${ageDays} days${receiveOnly ? ", receive-only" : ""})`,
      receiveOnly ? 0 : Math.min(ageDays / 730, 1) * 10, 10);
  }

  const score = max === 0 ? 0 : Math.round(points / max * 100);
  const verdict =
    score >= 75 ? "STRONG" :
    score >= 50 ? "SOLID" :
    score >= 30 ? "THIN" :
    score > 0 ? "WEAK" : "EMPTY";

  if (ok.some((r) => r.codeType === "contract")) flags.push("address is a contract on at least one chain: some snapshots only count plain wallets");
  if (ok.some((r) => r.codeType === "eip7702")) flags.push("address is EIP-7702 delegated on at least one chain: still your EOA, but some snapshots may read it as a contract");
  if (active.length === 1) flags.push("active on a single chain only: most multi-chain snapshots miss this wallet");
  if (totalTx > 0 && totalTx < 10) flags.push(`only ${totalTx} sent transactions in total: below the activity floor of most eligibility checks`);
  if (active.length > 0 && funded.length === 0) flags.push("no chain holds a usable balance: reads as a disposable or drained wallet");
  if (ageDays !== null && ageDays < 30) flags.push(`ethereum history is ${ageDays} days old: brand-new wallets are the first thing sybil filters cut`);
  if (totalTx === 0 && active.length === 0) flags.push("no activity and no balance on any readable chain");
  if (totalTx === 0 && funded.length > 0) flags.push("holds balances but has never sent a transaction: receive-only wallets fail activity checks");
  const failed = rows.filter((r) => r.error);
  if (failed.length) flags.push(`${failed.length} chain(s) unreadable this run (${failed.map((r) => r.chain).join(", ")}): score covers the rest`);

  return { score, verdict, reasons, flags, activeChains: active.length, fundedChains: funded.length, totalTx, deepest, ageDays };
}

// Public RPCs throttle bursts, so chains are read a few at a time instead
// of all 18 at once. Slower by a second, readable instead of 429s.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

async function checkWallet(address, opts = {}) {
  assertAddress(address);
  const chains = opts.chains ? findChains(opts.chains) : CHAINS;
  const rows = await mapLimit(chains, opts.concurrency || 3, (c) => checkChain(c, address, opts));
  const firstTxMs = opts.noAge ? null : await ethereumFirstTx(address, opts);
  const summary = scoreWallet(rows, firstTxMs, opts.nowMs);
  return { address, rows, firstTxMs, ...summary };
}

function formatBalance(wei, symbol) {
  if (wei === null) return "-";
  const whole = wei / 10n ** 18n;
  const frac = (wei % 10n ** 18n).toString().padStart(18, "0").slice(0, 4).replace(/0+$/, "");
  const text = frac ? `${whole}.${frac}` : `${whole}`;
  return `${text} ${symbol}`;
}

module.exports = { assertAddress, checkChain, checkWallet, scoreWallet, ethereumFirstTx, formatBalance, mapLimit, DUST_WEI };
