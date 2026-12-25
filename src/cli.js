#!/usr/bin/env node
// airdrop-checker CLI: multi-chain wallet activity and airdrop eligibility
// signals for one wallet, or a whole farm list at once.
const fs = require("node:fs");
const { checkWallet, formatBalance, mapLimit } = require("./check");
const { CHAINS } = require("./chains");

const USAGE = `airdrop-checker: multi-chain wallet activity + airdrop eligibility signals

Usage:
  node src/cli.js <address> [more addresses...]
  node src/cli.js --file wallets.txt        one address per line, # comments ok
  cat wallets.txt | node src/cli.js -

Options:
  --chains base,arbitrum,linea   only these chains (name or chain id)
  --json                         machine-readable output
  --csv                          one row per wallet (bulk mode)
  --no-age                       skip the Ethereum first-transaction lookup
  --help                         this text

Chains checked by default (${CHAINS.length}): ${CHAINS.map((c) => c.name).join(", ")}
Read-only, keyless public RPCs. It never signs and never sends anything.`;

function parseArgs(argv) {
  const opts = { addresses: [], chains: null, json: false, csv: false, noAge: false, file: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") opts.help = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--csv") opts.csv = true;
    else if (a === "--no-age") opts.noAge = true;
    else if (a === "--chains") opts.chains = (argv[++i] || "").split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--file") opts.file = argv[++i];
    else if (a === "-") opts.stdin = true;
    else if (a.startsWith("--")) throw new Error(`unknown option: ${a}\n\n${USAGE}`);
    else opts.addresses.push(a);
  }
  return opts;
}

function readAddressList(text) {
  return text.split(/\r?\n/).map((l) => l.split("#")[0].trim()).filter(Boolean);
}

function printWallet(result) {
  const lines = [];
  lines.push(`${result.address}`);
  lines.push(`  score ${result.score}/100  ${result.verdict}` +
    `  active chains ${result.activeChains}  funded ${result.fundedChains}` +
    `  total sent tx ${result.totalTx}` +
    (result.ageDays !== null ? `  ethereum age ${result.ageDays}d` : "  ethereum age unknown"));
  const active = result.rows.filter((r) => !r.error && (r.txCount > 0 || r.balanceWei > 0n));
  const idle = result.rows.filter((r) => !r.error && r.txCount === 0 && r.balanceWei === 0n);
  for (const r of active.sort((a, b) => b.txCount - a.txCount)) {
    lines.push(`    ${r.chain.padEnd(12)} tx ${String(r.txCount).padStart(6)}  balance ${formatBalance(r.balanceWei, r.symbol)}${r.codeType === "contract" ? "  [contract]" : r.codeType === "eip7702" ? "  [eip7702]" : ""}`);
  }
  if (idle.length) lines.push(`    idle: ${idle.map((r) => r.chain).join(", ")}`);
  for (const reason of result.reasons) lines.push(`    + ${reason}`);
  for (const flag of result.flags) lines.push(`    ! ${flag}`);
  return lines.join("\n");
}

function toJson(result) {
  return {
    address: result.address,
    score: result.score,
    verdict: result.verdict,
    activeChains: result.activeChains,
    fundedChains: result.fundedChains,
    totalTx: result.totalTx,
    deepestChainTx: result.deepest,
    ethereumAgeDays: result.ageDays,
    reasons: result.reasons,
    flags: result.flags,
    chains: result.rows.map((r) => ({
      chain: r.chain, chainId: r.chainId, txCount: r.txCount,
      balance: r.balanceWei === null ? null : formatBalance(r.balanceWei, r.symbol),
      codeType: r.codeType, error: r.error,
    })),
  };
}

async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help) { console.log(USAGE); return 0; }
  let addresses = [...opts.addresses];
  if (opts.file) addresses.push(...readAddressList(fs.readFileSync(opts.file, "utf8")));
  if (opts.stdin) addresses.push(...readAddressList(fs.readFileSync(0, "utf8")));
  addresses = [...new Set(addresses)];
  if (addresses.length === 0) { console.error(USAGE); return 64; }

  // Bulk lists run two wallets at a time with gentler per-wallet chain
  // concurrency, so a farm list finishes instead of queueing serially.
  const walletOpts = addresses.length > 1 ? { ...opts, concurrency: 2 } : opts;
  const results = await mapLimit(addresses, 2, (address) => checkWallet(address, walletOpts));

  if (opts.json) {
    console.log(JSON.stringify(results.map(toJson), null, 2));
  } else if (opts.csv) {
    console.log("address,score,verdict,active_chains,funded_chains,total_tx,deepest_chain_tx,ethereum_age_days");
    for (const r of results) {
      console.log([r.address, r.score, r.verdict, r.activeChains, r.fundedChains, r.totalTx, r.deepest, r.ageDays ?? ""].join(","));
    }
  } else {
    console.log(results.map(printWallet).join("\n\n"));
    if (results.length > 1) {
      const ranked = [...results].sort((a, b) => b.score - a.score);
      console.log("\nranking: " + ranked.map((r) => `${r.address.slice(0, 8)}.. ${r.score} ${r.verdict}`).join("  |  "));
    }
  }
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => { console.error(`error: ${err.message}`); process.exit(64); },
  );
}

module.exports = { parseArgs, readAddressList, printWallet, toJson };
