# airdrop-checker

**Airdrop checker CLI: multi-chain wallet activity, airdrop eligibility
signals and sybil-risk flags for any EVM wallet, right in your terminal.**
This is a wallet checker and eligibility checker for airdrop hunters: it
reads one wallet (or a whole farm list) across 18 chains, Ethereum, Base,
Arbitrum, Optimism, Linea, Scroll, zkSync Era, Blast, Zora, Mantle, Mode,
BNB Chain, Polygon, Avalanche, Gnosis, Celo, Unichain and Soneium, and
scores the footprint eligibility snapshots actually reward: active chains,
sent-transaction volume, depth on one chain, funded chains and Ethereum
wallet age. No API key, no signup, zero dependencies, read-only: it never
signs and never sends anything.

## Run it in one minute

Requires Node 18+. No install step, no dependencies.

```bash
git clone https://github.com/RieryBuild/airdrop-checker
cd airdrop-checker

# One wallet, all 18 chains
node src/cli.js 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045

# A whole farm list, ranked, or as CSV / JSON for a spreadsheet
node src/cli.js --file examples/wallets.txt
node src/cli.js --file wallets.txt --csv
cat wallets.txt | node src/cli.js - --json

# Only the chains you are farming
node src/cli.js <address> --chains base,arbitrum,linea
```

## Real examples

### A wallet every snapshot would take

vitalik.eth (`0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045`), live run:

```text
$ node src/cli.js 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045
0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045
  score 100/100  STRONG  active chains 17  funded 17  total sent tx 6131  ethereum age 4105d
    Ethereum     tx   5979  balance 5.9922 ETH  [eip7702]
    Base         tx     70  balance 3.1294 ETH  [eip7702]
    Optimism     tx     40  balance 0.181 ETH  [eip7702]
    Arbitrum     tx     14  balance 0.1594 ETH
    BNB Chain    tx     14  balance 0.1747 BNB  [eip7702]
    Scroll       tx      8  balance 0.0709 ETH
    Gnosis       tx      5  balance 8.7098 xDAI
    Polygon      tx      1  balance 593.3494 POL
    Linea        tx      0  balance 0.0068 ETH
    zkSync Era   tx      0  balance 0.0122 ETH
    Zora         tx      0  balance 0.5405 ETH
    Mantle       tx      0  balance 0.2751 MNT
    Mode         tx      0  balance 0.0016 ETH
    Avalanche    tx      0  balance 0.3249 AVAX
    Celo         tx      0  balance 1.8434 CELO
    Unichain     tx      0  balance 0.0003 ETH
    Soneium      tx      0  balance 0.0021 ETH
    + active chains (8 sent, 9 balance-only, 17 readable): 30.0/30
    + total sent transactions (6131): 30.0/30
    + deepest single chain (5979 tx): 15.0/15
    + funded chains (17): 15.0/15
    + ethereum age (4105 days): 10.0/10
    ! address is EIP-7702 delegated on at least one chain: still your EOA, but some snapshots may read it as a contract
    ! 1 chain(s) unreadable this run (Blast): score covers the rest
```

The `[eip7702]` marker means the address is an EIP-7702 delegated EOA on
that chain, still the same wallet but carrying code. Some snapshots may
read that as a contract, so the checker says so instead of hiding it.
`[contract]` marks a real contract wallet. One chain (Blast) was
unreadable in this run and is reported as such, never counted as idle.

### A wallet every snapshot would cut

The burn address, which has received plenty but never sent anything:

```text
$ node src/cli.js 0x000000000000000000000000000000000000dEaD --chains ethereum,base,arbitrum,optimism,linea,scroll
0x000000000000000000000000000000000000dEaD
  score 24/100  WEAK  active chains 6  funded 6  total sent tx 0  ethereum age 3559d
    Ethereum     tx      0  balance 12643.2099 ETH
    Base         tx      0  balance 4.6291 ETH
    Arbitrum     tx      0  balance 3.716 ETH
    Optimism     tx      0  balance 0.3133 ETH
    Linea        tx      0  balance 0.0091 ETH
    Scroll       tx      0  balance 0.0154 ETH
    + active chains (0 sent, 6 balance-only, 6 readable): 9.0/30
    + total sent transactions (0): 0.0/30
    + deepest single chain (0 tx): 0.0/15
    + funded chains (6): 15.0/15
    + ethereum age (3559 days, receive-only): 0.0/10
    ! holds balances but has never sent a transaction: receive-only wallets fail activity checks

```

### Bulk mode for a farm list

```bash
$ node src/cli.js --file examples/wallets.txt --chains ethereum,base,arbitrum,optimism,linea --csv
address,score,verdict,active_chains,funded_chains,total_tx,deepest_chain_tx,ethereum_age_days
0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045,83,STRONG,5,5,6103,5979,4105
0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe,33,THIN,5,3,0,0,4156
```

## How the score works

Every point is printed with its reason, so the number is auditable:

| Signal | Weight | Why snapshots care |
| --- | --- | --- |
| Active chains (sent a tx counts full, balance-only counts half) | 30 | Multi-chain activity is the first filter; presence alone is not activity |
| Total sent transactions, log scale | 30 | 10 tx is a start, 1000 tx is a history |
| Deepest single chain, log scale | 15 | One chain used seriously beats ten touched once |
| Funded chains (balance at least 0.0001 native) | 15 | Empty wallets read as disposable |
| Ethereum age (first transaction, zero if receive-only) | 10 | Brand-new wallets are what sybil filters cut first |

Verdicts: `STRONG` 75+, `SOLID` 50+, `THIN` 30+, `WEAK` above 0, `EMPTY` 0.
Flags call out the usual failure modes in plain words: single-chain only,
under 10 sent transactions, no funded chain, Ethereum history under 30
days, contract or delegated address, and chains that were unreadable this
run (excluded from the score, never counted as idle).

Honest limits: this measures the public footprint, not any project's
private eligibility list, and no score guarantees an airdrop. Sent
transactions come from the account nonce, so received-only activity does
not count, the same way most snapshots see it. Ethereum age uses
Routescan's keyless API and is best effort: if it is unreachable, age is
reported as unknown and the score renormalises over the readable signals
instead of guessing.

## How it reads chains without an API key

Each chain is read with one batched JSON-RPC request (`eth_getBalance`,
`eth_getTransactionCount`, `eth_getCode`) against public keyless RPCs,
two endpoints per chain with automatic fallback, a few chains at a time
so public endpoints do not throttle the burst. Override the chain set
with `--chains` (names or chain ids).

## Tests

```bash
node --test
```

13 tests cover scoring bands, sybil flags, unreadable-chain handling,
age renormalisation, RPC fallback through an injected fetch, and CLI
parsing. No network needed.

## License

MIT
