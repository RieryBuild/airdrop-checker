// Chains checked by default: the L1/L2 set airdrop hunters actually farm.
// Every endpoint is a public, keyless RPC. Two per chain: if the first is
// down or rate-limited, the second answers. No API key, no signup.
const CHAINS = [
  { id: 1, name: "Ethereum", symbol: "ETH", rpcs: ["https://ethereum-rpc.publicnode.com", "https://eth.llamarpc.com"] },
  { id: 8453, name: "Base", symbol: "ETH", rpcs: ["https://base-rpc.publicnode.com", "https://base.llamarpc.com"] },
  { id: 42161, name: "Arbitrum", symbol: "ETH", rpcs: ["https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.llamarpc.com"] },
  { id: 10, name: "Optimism", symbol: "ETH", rpcs: ["https://optimism-rpc.publicnode.com", "https://optimism.llamarpc.com"] },
  { id: 59144, name: "Linea", symbol: "ETH", rpcs: ["https://linea-rpc.publicnode.com", "https://rpc.linea.build"] },
  { id: 534352, name: "Scroll", symbol: "ETH", rpcs: ["https://scroll-rpc.publicnode.com", "https://rpc.scroll.io"] },
  { id: 324, name: "zkSync Era", symbol: "ETH", rpcs: ["https://zksync-rpc.publicnode.com", "https://mainnet.era.zksync.io"] },
  { id: 81457, name: "Blast", symbol: "ETH", rpcs: ["https://rpc.blast.io", "https://blast.blockpi.network/v1/rpc/public"] },
  { id: 7777777, name: "Zora", symbol: "ETH", rpcs: ["https://rpc.zora.energy", "https://zora.drpc.org"] },
  { id: 5000, name: "Mantle", symbol: "MNT", rpcs: ["https://mantle-rpc.publicnode.com", "https://rpc.mantle.xyz"] },
  { id: 34443, name: "Mode", symbol: "ETH", rpcs: ["https://mainnet.mode.network", "https://mode.drpc.org"] },
  { id: 56, name: "BNB Chain", symbol: "BNB", rpcs: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.binance.org"] },
  { id: 137, name: "Polygon", symbol: "POL", rpcs: ["https://polygon-bor-rpc.publicnode.com", "https://polygon.llamarpc.com"] },
  { id: 43114, name: "Avalanche", symbol: "AVAX", rpcs: ["https://avalanche-c-chain-rpc.publicnode.com", "https://api.avax.network/ext/bc/C/rpc"] },
  { id: 100, name: "Gnosis", symbol: "xDAI", rpcs: ["https://gnosis-rpc.publicnode.com", "https://rpc.gnosischain.com"] },
  { id: 42220, name: "Celo", symbol: "CELO", rpcs: ["https://celo-rpc.publicnode.com", "https://forno.celo.org"] },
  { id: 130, name: "Unichain", symbol: "ETH", rpcs: ["https://unichain-rpc.publicnode.com", "https://mainnet.unichain.org"] },
  { id: 1868, name: "Soneium", symbol: "ETH", rpcs: ["https://soneium-rpc.publicnode.com", "https://rpc.soneium.org"] },
];

function findChains(names) {
  if (!names || names.length === 0) return CHAINS;
  const wanted = names.map((n) => n.toLowerCase().replace(/[\s_-]/g, ""));
  const picked = CHAINS.filter((c) =>
    wanted.includes(c.name.toLowerCase().replace(/[\s_-]/g, "")) || wanted.includes(String(c.id)));
  const unknown = names.filter((n) =>
    !CHAINS.some((c) => c.name.toLowerCase().replace(/[\s_-]/g, "") === n.toLowerCase().replace(/[\s_-]/g, "") || String(c.id) === n));
  if (unknown.length) throw new Error(`unknown chain(s): ${unknown.join(", ")}. Known: ${CHAINS.map((c) => c.name).join(", ")}`);
  return picked;
}

module.exports = { CHAINS, findChains };
