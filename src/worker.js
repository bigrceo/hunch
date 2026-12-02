// HUNCH worker: serves the site, the /api/* feed and runs the keeper every minute (cron).
// Keeper: opens the hourly + daily rounds (strikes from the Hyperliquid mark at the open),
// settles them at the Hyperliquid mark at close, and mirrors both on-chain when BOOK + KEEPER_KEY are set.
import { roundOf, assetsFor, strikesFor, realizedVol, HOUR, DAY } from "../public/schedule.js";
import { createWalletClient, createPublicClient, http, defineChain, stringToHex, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const HL = "https://api.hyperliquid.xyz/info";
const hl = (body) => fetch(HL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => { if (!r.ok) throw new Error("hl " + r.status); return r.json(); });
export const elysium = defineChain({ id: 99901, name: "Elysium", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: ["https://rpc.elysium.kinetiq.xyz"] } } });
export const ABI = parseAbi([
  "function count() view returns (uint256)",
  "function markets(uint256) view returns (bytes32 asset,uint128 strike,uint64 lockTime,uint64 closeTime,uint128 yesPool,uint128 noPool,uint128 settlePx,uint8 state)",
  "function listMany(bytes32 round,bytes32[] assets,uint128[] strikes,uint64 lockTime,uint64 closeTime)",
  "function settleMany(uint256[] ids,uint128[] pxs)",
]);
const E8 = (p) => BigInt(Math.round(p * 1e8));

async function marks() {
  const [[m1, c1], [m2, c2]] = await Promise.all([hl({ type: "metaAndAssetCtxs" }), hl({ type: "metaAndAssetCtxs", dex: "xyz" })]);
  const out = {};
  m1.universe.forEach((u, i) => (out[u.name] = { mark: +c1[i].markPx, prev: +c1[i].prevDayPx, vlm: +c1[i].dayNtlVlm }));
  m2.universe.forEach((u, i) => (out[u.name] = { mark: +c2[i].markPx, prev: +c2[i].prevDayPx, vlm: +c2[i].dayNtlVlm }));
  return out;
}
async function candles(coin, interval, start, end) {
  return (await hl({ type: "candleSnapshot", req: { coin, interval, startTime: start, endTime: end } })) || [];
}
// Mark at an instant in the past: the 1m candle covering it (open = price at the minute).
async function pxAt(coin, t, field = "o") {
  const k = await candles(coin, "1m", t - 60e3, t + 60e3);
  const c = k.find((x) => x.t === t) || k.find((x) => x.T >= t) || k[k.length - 1];
  return c ? +c[field] : null;
}

const ALL = [...new Set([...assetsFor("hourly"), ...assetsFor("daily")])];
const kvGet = async (env, k, d) => (await env.KV.get(k, "json")) ?? d;

function chain(env) {
  if (!env.BOOK || !env.KEEPER_KEY) return null;
  const account = privateKeyToAccount(env.KEEPER_KEY);
  return {
    pub: createPublicClient({ chain: elysium, transport: http(env.RPC_URL || undefined, { retryCount: 4, retryDelay: 2500 }) }),
    wal: createWalletClient({ chain: elysium, transport: http(env.RPC_URL || undefined, { retryCount: 4, retryDelay: 2500 }), account }),
    book: env.BOOK,
  };
}

async function openRound(env, kind, now, mk, c) {
  const r = roundOf(kind, now);
  if (await env.KV.get("round:" + r.key)) return null;
  const late = now - r.start > 2 * 60e3;
  const markets = [];
  for (const asset of assetsFor(kind)) {
    const open = late ? (await pxAt(asset, r.start)) ?? mk[asset]?.mark : mk[asset]?.mark;
    if (!open) continue;
    for (const strike of strikesFor(kind, asset, open)) markets.push({ asset, strike, open });
  }
  if (c && r.lock > now + 60e3) {
    const first = Number(await c.pub.readContract({ address: c.book, abi: ABI, functionName: "count" }));
    const hash = await c.wal.writeContract({ address: c.book, abi: ABI, functionName: "listMany", gas: 1_500_000n, gasPrice: 1_000_000_000n,
      args: [stringToHex(r.key, { size: 32 }), markets.map((m) => stringToHex(m.asset, { size: 32 })), markets.map((m) => E8(m.strike)), BigInt(r.lock / 1e3), BigInt(r.close / 1e3)] });
    markets.forEach((m, i) => (m.id = first + i));
    r.listTx = hash;
  }
  const round = { ...r, markets, settled: false };
  await env.KV.put("round:" + r.key, JSON.stringify(round));
  return round;
}

async function settleRound(env, key, now, mk, c) {
  const r = await kvGet(env, "round:" + key, null);
  if (!r || r.settled || now < r.close) return null;
  const live = now - r.close < 3 * 60e3;
  const px = {};
  for (const a of new Set(r.markets.map((m) => m.asset))) px[a] = live ? mk[a]?.mark : await pxAt(a, r.close);
  const ids = [], pxs = [];
  for (const m of r.markets) {
    m.settlePx = px[m.asset];
    m.outcome = m.settlePx > m.strike ? "YES" : "NO";
    if (m.id !== undefined && m.settlePx) { ids.push(BigInt(m.id)); pxs.push(E8(m.settlePx)); }
  }
  r.src = live ? "mark" : "1m";
  if (c && ids.length) r.settleTx = await c.wal.writeContract({ address: c.book, abi: ABI, functionName: "settleMany", gas: 1_500_000n, gasPrice: 1_000_000_000n, args: [ids, pxs] });
  r.settled = true; r.settledAt = now;
  await env.KV.put("round:" + key, JSON.stringify(r));
  const hist = await kvGet(env, "hist", []);
  hist.unshift({ key: r.key, kind: r.kind, close: r.close, src: r.src, tx: r.settleTx || null, markets: r.markets.map(({ asset, strike, open, settlePx, outcome, id }) => ({ asset, strike, open, settlePx, outcome, id })) });
  await env.KV.put("hist", JSON.stringify(hist.slice(0, 400)));
  return r;
}

// First boot: rebuild the last 48 hourly and 7 daily rounds from Hyperliquid candles so the record is never empty.
async function backfill(env, now) {
  const hist = [];
  const series = {};
  for (const a of ALL) series[a] = { h: await candles(a, "1h", now - 49 * HOUR, now), d: await candles(a, "1d", now - 8 * DAY, now) };
  for (const kind of ["hourly", "daily"]) {
    const len = kind === "hourly" ? HOUR : DAY, n = kind === "hourly" ? 48 : 7;
    const cur = roundOf(kind, now).start;
    for (let i = 1; i <= n; i++) {
      const start = cur - i * len, markets = [];
      for (const a of assetsFor(kind)) {
        const k = series[a][kind === "hourly" ? "h" : "d"].find((x) => x.t === start);
        if (!k) continue;
        for (const strike of strikesFor(kind, a, +k.o)) markets.push({ asset: a, strike, open: +k.o, settlePx: +k.c, outcome: +k.c > strike ? "YES" : "NO" });
      }
      if (markets.length) hist.push({ key: `${kind}:${start}`, kind, close: start + len, src: "backfill", markets });
    }
  }
  hist.sort((a, b) => b.close - a.close);
  await env.KV.put("hist", JSON.stringify(hist));
}

async function vols(env, now) {
  const v = {};
  await Promise.all(ALL.map(async (a) => {
    const k = await candles(a, "1h", now - 7 * DAY, now);
    v[a] = realizedVol(k.map((x) => +x.c), 8760);
  }));
  await env.KV.put("vols", JSON.stringify({ at: now, v }));
}

// 5-minute flash rounds: one KV key (current round + last 30 bells), one write per bell.
async function flash(env, now, mk, c, log) {
  const f = await kvGet(env, "flash", { cur: null, done: [] });
  let changed = false;
  const cur = f.cur;
  if (cur && now >= cur.close) {
    const live = now - cur.close < 2 * 60e3;
    const ids = [], pxs = [];
    for (const m of cur.markets) {
      m.settlePx = live ? mk[m.asset]?.mark : await pxAt(m.asset, cur.close);
      m.outcome = m.settlePx > m.strike ? "YES" : "NO";
      if (m.id !== undefined && m.settlePx) { ids.push(BigInt(m.id)); pxs.push(E8(m.settlePx)); }
    }
    cur.src = live ? "mark" : "1m";
    if (c && ids.length) { try { cur.tx = await c.wal.writeContract({ address: c.book, abi: ABI, functionName: "settleMany", gas: 1_500_000n, gasPrice: 1_000_000_000n, args: [ids, pxs] }); } catch (e) { log.push("flash settle err " + e.message); } }
    f.done = [cur, ...f.done].slice(0, 30); f.cur = null; changed = true; log.push("flash settled " + cur.key);
  }
  const r = roundOf("flash", now);
  if (!f.cur && r.lock > now + 15e3 && !f.done.some((x) => x.key === r.key)) {
    const markets = assetsFor("flash").filter((a) => mk[a]).map((asset) => ({ asset, strike: strikesFor("flash", asset, mk[asset].mark)[0], open: mk[asset].mark }));
    if (c) {
      const first = Number(await c.pub.readContract({ address: c.book, abi: ABI, functionName: "count" }));
      r.listTx = await c.wal.writeContract({ address: c.book, abi: ABI, functionName: "listMany", gas: 1_500_000n, gasPrice: 1_000_000_000n,
        args: [stringToHex(r.key, { size: 32 }), markets.map((m) => stringToHex(m.asset, { size: 32 })), markets.map((m) => E8(m.strike)), BigInt(r.lock / 1e3), BigInt(r.close / 1e3)] });
      markets.forEach((m, i) => (m.id = first + i));
    }
    f.cur = { ...r, markets }; changed = true; log.push("flash opened " + r.key);
  }
  if (changed) await env.KV.put("flash", JSON.stringify(f));
}

export async function keeper(env, now = Date.now()) {
  const log = [];
  const mk = await marks();
  const c = chain(env);
  if (!(await env.KV.get("hist"))) { await backfill(env, now); log.push("backfill"); }
  const v = await kvGet(env, "vols", null);
  if (!v || now - v.at > HOUR) { await vols(env, now); log.push("vols"); }
  try { await flash(env, now, mk, c, log); } catch (e) { log.push("flash err " + e.message); }
  for (const kind of ["hourly", "daily"]) {
    const len = kind === "hourly" ? HOUR : DAY, r = roundOf(kind, now);
    const prev = `${kind}:${r.start - len}`;
    try { if (await settleRound(env, prev, now, mk, c)) log.push("settled " + prev); } catch (e) { log.push("settle err " + e.message); }
    try { if (await openRound(env, kind, now, mk, c)) log.push("opened " + r.key); } catch (e) { log.push("open err " + e.message); }
  }
  return log;
}

async function pools(env, rounds) {
  if (!env.BOOK) return {};
  const pub = createPublicClient({ chain: elysium, transport: http() });
  const ids = rounds.flatMap((r) => r.markets.filter((m) => m.id !== undefined).map((m) => m.id));
  const out = {};
  await Promise.all(ids.map(async (id) => {
    const m = await pub.readContract({ address: env.BOOK, abi: ABI, functionName: "markets", args: [BigInt(id)] });
    out[id] = { yes: Number(m[4]) / 1e18, no: Number(m[5]) / 1e18, state: m[7] };
  }));
  return out;
}

async function state(env) {
  const now = Date.now();
  const [mk, v, h, d] = await Promise.all([marks(), kvGet(env, "vols", { v: {} }), kvGet(env, "round:" + roundOf("hourly", now).key, null), kvGet(env, "round:" + roundOf("daily", now).key, null)]);
  const f = await kvGet(env, "flash", { cur: null, done: [] });
  const rounds = [f.cur, h, d].filter(Boolean);
  let pl = {};
  try { pl = await pools(env, rounds); } catch (e) {}
  const live = {};
  for (const a of ALL) if (mk[a]) live[a] = { ...mk[a], vol: v.v[a] ?? null };
  return { now, book: env.BOOK || null, live, rounds, pools: pl, flashDone: f.done.slice(0, 12) };
}

// No cron slot left on the account: the keeper runs on traffic + an external 1-min ping, at most once per 30s per colo.
async function tick(env) {
  const c = caches.default, k = new Request("https://keeper.lock/tick");
  if (await c.match(k)) return;
  await c.put(k, new Response("1", { headers: { "cache-control": "public, max-age=30" } }));
  try { const l = await keeper(env); if (l.length) console.log(l.join(" | ")); } catch (e) { console.log("keeper", e.message); }
}

const json = (d, age = 0) => new Response(JSON.stringify(d), { headers: { "content-type": "application/json", "cache-control": `public, max-age=${age}`, "access-control-allow-origin": "*" } });

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === "/api/state" || url.pathname === "/api/tick") ctx.waitUntil(tick(env));
    if (url.pathname === "/api/tick") return json({ ok: true });
    if (url.pathname === "/api/state") {
      const cache = caches.default, key = new Request(url.origin + "/api/state");
      let res = await cache.match(key);
      if (res) return res;
      try { res = json(await state(env), 5); ctx.waitUntil(cache.put(key, res.clone())); return res; }
      catch (e) { return json({ error: "hyperliquid unreachable" }); }
    }
    if (url.pathname === "/api/history") return json(await kvGet(env, "hist", []), 20);
    if (url.pathname === "/api/round") return json(await kvGet(env, "round:" + url.searchParams.get("key"), null), 20);
    // HTML pages: inline the cached market state so the board paints on first render, no loading state
    const page = await env.ASSETS.fetch(req);
    if (!(page.headers.get("content-type") || "").includes("text/html")) return page;
    const cache = caches.default, key = new Request(url.origin + "/api/state");
    let st = await cache.match(key);
    if (!st) { try { st = json(await state(env), 5); ctx.waitUntil(cache.put(key, st.clone())); } catch { return page; } }
    const body = (await page.text()).replace("</head>", `<script>window.__STATE=${(await st.text()).replace(/</g, "\\u003c")}</script></head>`);
    ctx.waitUntil(tick(env));
    return new Response(body, { status: page.status, headers: { "content-type": "text/html;charset=utf-8", "cache-control": "no-store" } });
  },
  async scheduled(evt, env, ctx) { ctx.waitUntil(keeper(env).then((l) => l.length && console.log(l.join(" | ")))); },
};
