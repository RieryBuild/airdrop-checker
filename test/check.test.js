const test = require("node:test");
const assert = require("node:assert/strict");
const { assertAddress, checkWallet, scoreWallet, formatBalance } = require("../src/check");
const { findChains } = require("../src/chains");
const { parseArgs, readAddressList } = require("../src/cli");

const row = (chain, txCount, balanceWei = 0n, extra = {}) =>
  ({ chain, chainId: 1, symbol: "ETH", txCount, balanceWei, codeType: "eoa", error: null, ...extra });

test("address validation accepts checksummed, rejects junk", () => {
  assert.equal(assertAddress("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"),
    "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045");
  assert.throws(() => assertAddress("vitalik.eth"), /not an EVM address/);
  assert.throws(() => assertAddress("0x1234"), /not an EVM address/);
  assert.throws(() => assertAddress(""), /not an EVM address/);
});

test("empty wallet scores 0 EMPTY with the no-activity flag", () => {
  const s = scoreWallet([row("Ethereum", 0), row("Base", 0)], null);
  assert.equal(s.score, 0);
  assert.equal(s.verdict, "EMPTY");
  assert.ok(s.flags.some((f) => f.includes("no activity")));
});

test("strong multi-chain wallet scores STRONG", () => {
  const rows = Array.from({ length: 12 }, (_, i) =>
    row(`Chain${i}`, 200 - i * 10, 10n ** 18n));
  const firstTx = Date.now() - 1000 * 86400000;
  const s = scoreWallet(rows, firstTx);
  assert.ok(s.score >= 75, `score ${s.score}`);
  assert.equal(s.verdict, "STRONG");
  assert.equal(s.activeChains, 12);
  assert.equal(s.ageDays, 1000);
});

test("single-chain thin wallet is flagged, not flattered", () => {
  const s = scoreWallet([row("Base", 3, 0n), row("Ethereum", 0)], null);
  assert.ok(s.flags.some((f) => f.includes("single chain")));
  assert.ok(s.flags.some((f) => f.includes("only 3 sent")));
  assert.ok(s.flags.some((f) => f.includes("no chain holds")));
  assert.ok(s.score < 30, `score ${s.score}`);
});

test("brand-new ethereum history gets the sybil flag", () => {
  const rows = [row("Ethereum", 50, 10n ** 18n), row("Base", 40, 10n ** 18n)];
  const s = scoreWallet(rows, Date.now() - 5 * 86400000);
  assert.ok(s.flags.some((f) => f.includes("brand-new")));
});

test("unreadable chains are reported and excluded, never counted as idle", () => {
  const rows = [row("Ethereum", 100, 10n ** 18n),
    { chain: "Base", chainId: 8453, symbol: "ETH", txCount: null, balanceWei: null, codeType: null, error: "HTTP 429" }];
  const s = scoreWallet(rows, null);
  assert.ok(s.flags.some((f) => f.includes("unreadable") && f.includes("Base")));
  assert.equal(s.totalTx, 100);
});

test("score renormalises when age is unknown instead of punishing it", () => {
  const rows = Array.from({ length: 10 }, (_, i) => row(`C${i}`, 1000, 10n ** 18n));
  const withAge = scoreWallet(rows, Date.now() - 800 * 86400000);
  const withoutAge = scoreWallet(rows, null);
  assert.equal(withAge.score, 100);
  assert.equal(withoutAge.score, 100);
  assert.equal(withoutAge.ageDays, null);
});

test("contract and EIP-7702 addresses are flagged distinctly", () => {
  const c = scoreWallet([row("Ethereum", 0, 10n ** 18n, { codeType: "contract" })], null);
  assert.ok(c.flags.some((f) => f.includes("is a contract")));
  const d = scoreWallet([row("Ethereum", 0, 10n ** 18n, { codeType: "eip7702" })], null);
  assert.ok(d.flags.some((f) => f.includes("EIP-7702 delegated")));
});

test("formatBalance trims to 4 decimals and handles zero", () => {
  assert.equal(formatBalance(0n, "ETH"), "0 ETH");
  assert.equal(formatBalance(15n * 10n ** 17n, "ETH"), "1.5 ETH");
  assert.equal(formatBalance(123456789n * 10n ** 12n, "BNB"), "123.4567 BNB");
  assert.equal(formatBalance(null, "ETH"), "-");
});

test("findChains matches names loosely and rejects unknown", () => {
  assert.deepEqual(findChains(["base", "42161", "zksync era"]).map((c) => c.name),
    ["Base", "Arbitrum", "zkSync Era"]);
  assert.throws(() => findChains(["solana"]), /unknown chain/);
});

test("checkWallet reads chains through injected fetch, falls back on failure", async () => {
  const address = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
  let calls = 0;
  const fetchImpl = async (url) => {
    calls++;
    if (String(url).includes("routescan")) {
      return { ok: true, json: async () => ({ status: "1", result: [{ timeStamp: "1443428683" }] }) };
    }
    if (calls === 1) return { ok: false, status: 429, json: async () => ({}) };
    return {
      ok: true,
      json: async () => [
        { id: 1, result: "0xde0b6b3a7640000" },
        { id: 2, result: "0x64" },
        { id: 3, result: "0x" },
      ],
    };
  };
  const r = await checkWallet(address, { chains: ["ethereum"], fetchImpl });
  assert.equal(r.rows[0].txCount, 100);
  assert.equal(r.rows[0].balanceWei, 10n ** 18n);
  assert.equal(r.rows[0].error, null);
  assert.ok(r.ageDays > 3000);
});

test("cli parsing and wallet-list reading", () => {
  const opts = parseArgs(["0xabc", "--chains", "base,linea", "--csv"]);
  assert.deepEqual(opts.chains, ["base", "linea"]);
  assert.equal(opts.csv, true);
  assert.throws(() => parseArgs(["--nope"]), /unknown option/);
  assert.deepEqual(readAddressList("0xaaa # main\n\n0xbbb\n  0xccc  "),
    ["0xaaa", "0xbbb", "0xccc"]);
});

test("funded but never sent scores WEAK, not THIN (burn-address shape)", () => {
  const rows = Array.from({ length: 6 }, (_, i) => row(`C${i}`, 0, 10n ** 18n));
  rows[0].chainId = 1;
  const s = scoreWallet(rows, Date.now() - 3559 * 86400000);
  assert.equal(s.verdict, "WEAK");
  assert.ok(s.flags.some((f) => f.includes("receive-only")));
  assert.ok(s.reasons.some((r) => r.includes("balance-only")));
});
