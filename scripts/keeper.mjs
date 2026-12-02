// HUNCH on-chain keeper. Runs in GitHub Actions (the public Elysium RPC rate-limits Cloudflare IPs).
// The worker decides rounds and prices (strike from the HL mark at the open, settle price = HL mark at the bell);
// this loop mirrors them on HunchBook: listMany when a round opens, settleMany when the worker has settled it.
//   KEEPER_KEY=0x… BOOK=0x… HUNCH_URL=https://… node scripts/keeper.mjs [minutes]
import { createPublicClient, createWalletClient, http, defineChain, parseAbi, stringToHex, hexToString } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const URL_ = process.env.HUNCH_URL || "https://hunch-ely.qubit-web.workers.dev";
const BOOK = process.env.BOOK, KEY = process.env.KEEPER_KEY;
const RUN_MIN = +(process.argv[2] || 350);
if (!BOOK || !KEY) throw new Error("BOOK and KEEPER_KEY required");
const chain = defineChain({ id: 99901, name: "Elysium", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [process.env.RPC_URL || "https://rpc.elysium.kinetiq.xyz"] } } });
const ABI = parseAbi([
  "function count() view returns (uint256)",
  "function roundListed(bytes32) view returns (bool)",
  "function markets(uint256) view returns (bytes32 asset,uint128 strike,uint64 lockTime,uint64 closeTime,uint128 yesPool,uint128 noPool,uint128 settlePx,uint8 state)",
  "function listMany(bytes32 round,bytes32[] assets,uint128[] strikes,uint64 lockTime,uint64 closeTime)",
  "function settleMany(uint256[] ids,uint128[] pxs)",
]);
const transport = http(undefined, { retryCount: 4, retryDelay: 2000 });
const pub = createPublicClient({ chain, transport });
const wal = createWalletClient({ chain, transport, account: privateKeyToAccount(KEY) });
const E8 = (p) => BigInt(Math.round(p * 1e8));
const tag = (asset, strike, close) => `${asset}|${E8(strike)}|${Math.round(close / 1e3)}`;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// id index: asset|strike|close -> { id, open }
const idx = new Map();
let scanned = 0;
async function scan() {
  const n = Number(await pub.readContract({ address: BOOK, abi: ABI, functionName: "count" }));
  for (let i = Math.max(scanned, n - 400); i < n; i++) {
    const m = await pub.readContract({ address: BOOK, abi: ABI, functionName: "markets", args: [BigInt(i)] });
    idx.set(`${hexToString(m[0], { size: 32 }).replace(/\0+$/, "")}|${m[1]}|${m[3]}`, { id: i, open: m[7] === 0 });
  }
  scanned = n;
}
import { execFileSync } from "node:child_process";
// HUNCH_IP: local testing only, for networks that block *.workers.dev (curl --resolve to a Cloudflare edge IP)
const get = async (p) => process.env.HUNCH_IP
  ? JSON.parse(execFileSync("curl", ["-s", "-m", "30", "--resolve", `${new URL(URL_).host}:443:${process.env.HUNCH_IP}`, URL_ + p]).toString())
  : (await fetch(URL_ + p, { headers: { "cache-control": "no-cache" } })).json();
const send = async (fn, args) => {
  const hash = await wal.writeContract({ address: BOOK, abi: ABI, functionName: fn, args, gas: 1_500_000n, gasPrice: 1_000_000_000n });
  await pub.waitForTransactionReceipt({ hash, timeout: 60_000 });
  return hash;
};

async function tick() {
  const now = Date.now();
  const [st, hist] = await Promise.all([get("/api/state"), get("/api/history")]);
  if (st.error) throw new Error("state: " + st.error);
  await scan();
  // 1. list rounds that are open for stakes and not on-chain yet
  for (const r of st.rounds) {
    if (now > r.lock - 20e3) continue;
    const key = stringToHex(r.key, { size: 32 });
    if (await pub.readContract({ address: BOOK, abi: ABI, functionName: "roundListed", args: [key] })) continue;
    const h = await send("listMany", [key, r.markets.map((m) => stringToHex(m.asset, { size: 32 })), r.markets.map((m) => E8(m.strike)), BigInt(r.lock / 1e3), BigInt(r.close / 1e3)]);
    log("listed", r.key, r.markets.length, "markets", h);
    await scan();
  }
  // 2. settle what the worker has settled (5-min bells + hourly/daily record)
  const done = [...(st.flashDone || []), ...hist.slice(0, 20)];
  const ids = [], pxs = [];
  for (const r of done) for (const m of r.markets) {
    if (!m.settlePx) continue;
    const e = idx.get(tag(m.asset, m.strike, r.close));
    if (e && e.open) { ids.push(BigInt(e.id)); pxs.push(E8(m.settlePx)); e.open = false; }
  }
  if (ids.length) log("settled", ids.length, "markets", await send("settleMany", [ids, pxs]));
}

const end = Date.now() + RUN_MIN * 60e3;
log("keeper up", BOOK, "until", new Date(end).toISOString());
while (Date.now() < end) {
  try { await tick(); } catch (e) { log("tick error", (e.shortMessage || e.message || String(e)).slice(0, 200)); }
  await new Promise((r) => setTimeout(r, 15e3));
}
