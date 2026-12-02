import { LABEL, fairYes, multiple, fmtPx } from "/schedule.js";
const NIL = document.createElement("div"); NIL.appendChild(document.createTextNode(""));
const $ = (s) => document.querySelector(s) || NIL;
const el = (h) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild; };
let S = null, HIST = [], filter = "all", shown = 30, user = null, viem = null, heroIdx = 0;
const ABI = [
  { type: "function", name: "stake", stateMutability: "payable", inputs: [{ type: "uint256" }, { type: "bool" }], outputs: [] },
  { type: "function", name: "stakes", stateMutability: "view", inputs: [{ type: "uint256" }, { type: "address" }, { type: "uint256" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "payout", stateMutability: "view", inputs: [{ type: "uint256" }, { type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "claimed", stateMutability: "view", inputs: [{ type: "uint256" }, { type: "address" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "claimMany", stateMutability: "nonpayable", inputs: [{ type: "uint256[]" }], outputs: [] },
];
const CHAIN = { id: 99901, name: "Elysium", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: ["https://rpc.elysium.kinetiq.xyz"] } } };

const utc = (t) => new Date(t).toISOString().slice(11, 16);
const day = (t) => new Date(t).toISOString().slice(5, 10).replace("-", "/");
const cd = (ms) => { if (ms <= 0) return "00:00"; const s = Math.floor(ms / 1e3), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : String(m).padStart(2, "0")) + ":" + String(x).padStart(2, "0"); };
const pct = (p) => Math.round(p * 100) + "%";
const hype = (x) => (x >= 100 ? x.toFixed(0) : x >= 1 ? x.toFixed(2) : x.toFixed(3)) + " HYPE";

function enrich(r, m) {
  const lv = S.live[m.asset] || {};
  const left = r.close - Date.now();
  const fair = lv.mark ? fairYes(lv.mark, m.strike, lv.vol || 0.6, left) : 0.5;
  const pool = m.id !== undefined ? S.pools[m.id] : null;
  const tot = pool ? pool.yes + pool.no : 0;
  const crowd = tot ? pool.yes / tot : null;
  return { ...m, r, lv, fair, pool, tot, crowd, yesP: crowd ?? fair, locked: Date.now() >= r.lock };
}

function rowHtml(x) {
  const d = x.lv.mark ? (x.lv.mark / x.strike - 1) * 100 : 0;
  const mY = x.pool ? multiple(x.pool.yes, x.pool.no, true) : null, mN = x.pool ? multiple(x.pool.yes, x.pool.no, false) : null;
  const acts = x.locked ? `<div class="locked">LOCKED · SETTLES ${utc(x.r.close)}</div>` :
    `<div class="acts"><button class="y" data-k="${x.r.key}" data-a="${x.asset}" data-s="${x.strike}" data-side="yes">YES ${pct(x.yesP)}<small>${mY ? mY.toFixed(2) + "×" : "fair " + (1 / x.fair).toFixed(2) + "×"}</small></button><button class="n" data-k="${x.r.key}" data-a="${x.asset}" data-s="${x.strike}" data-side="no">NO ${pct(1 - x.yesP)}<small>${mN ? mN.toFixed(2) + "×" : "fair " + (1 / (1 - x.fair)).toFixed(2) + "×"}</small></button></div>`;
  return `<div class="br"><div class="asset">${LABEL(x.asset)}<small>${x.asset.startsWith("xyz:") ? "HIP-3 stock perp" : "HyperCore perp"}</small></div>
<div class="q">Close above <b>${fmtPx(x.strike)}</b> at ${utc(x.r.close)}${x.r.kind === "daily" ? " UTC " + day(x.r.close) : ""}?</div>
<div class="dist">${x.lv.mark ? fmtPx(x.lv.mark) : "—"}<br><span class="${d >= 0 ? "up" : "down"}">${d >= 0 ? "+" : ""}${d.toFixed(2)}% vs strike</span></div>
<div class="odds"><div class="ol"><span class="up">${pct(x.yesP)}</span><span>${x.crowd !== null ? "CROWD" : "HL FAIR"}</span><span class="down">${pct(1 - x.yesP)}</span></div><div class="ob"><i style="width:${x.yesP * 100}%"></i></div></div>
<div class="pool">${x.pool ? `Pool <b>${hype(x.tot)}</b>` : "Pool —"}</div>${acts}</div>`;
}

function renderBook(id, r) {
  const box = $(id);
  if (!r) { box.innerHTML = `<div class="group"><span>Waiting for the keeper to open this round…</span></div>`; return; }
  const rows = r.markets.map((m) => enrich(r, m));
  const left = r.lock - Date.now();
  box.innerHTML = `<div class="group"><span>ROUND ${r.kind.toUpperCase()} · ${day(r.start)} ${utc(r.start)} → ${utc(r.close)} UTC</span><span>${left > 0 ? "STAKES CLOSE IN " + cd(left) : "LOCKED · SETTLING AT " + utc(r.close)}</span></div>
<div class="bh"><span>MARKET</span><span>QUESTION</span><span>MARK NOW</span><span>ODDS</span><span>POOL</span><span style="text-align:right">TAKE A SIDE</span></div>` + rows.map(rowHtml).join("");
}

function hero() {
  const r = S.rounds.find((x) => x.kind === "flash") || S.rounds.find((x) => x.kind === "hourly"); if (!r) return;
  $("#heroEyebrow").firstChild.textContent = r.kind === "flash" ? "Next bell at " : "This hour closes at ";
  const all = r.markets.map((m) => enrich(r, m));
  const x = all[heroIdx % all.length];
  $("#heroQ").innerHTML = `Will ${LABEL(x.asset)} close above <em>${fmtPx(x.strike)}</em>?`;
  $("#heroClose").textContent = utc(r.close);
  $("#heroYes").textContent = pct(x.yesP); $("#heroNo").textContent = pct(1 - x.yesP);
  $("#heroBar").style.width = x.yesP * 100 + "%";
  $("#heroCd").textContent = cd(r.close - Date.now());
  const last = (S.flashDone || [])[0];
  if (last) $("#proof").innerHTML = "Last bell " + utc(last.close) + " UTC · " + last.markets.map((m) => `${LABEL(m.asset)} ${fmtPx(m.settlePx)} vs ${fmtPx(m.strike)} <b class="${m.outcome === "YES" ? "up" : "down"}">${m.outcome}</b>`).join(" · ");
  $("#heroNote").textContent = `${LABEL(x.asset)} mark ${x.lv.mark ? fmtPx(x.lv.mark) : "—"} · ${x.crowd !== null ? "crowd odds from the on-chain pool" : "fair odds from Hyperliquid realised vol"} · stakes close ${utc(r.lock)} UTC`;
  for (const [b, s] of [["#heroBtnYes", "yes"], ["#heroBtnNo", "no"]]) Object.assign($(b).dataset, { k: r.key, a: x.asset, s: x.strike, side: s });
  $("#heroBtnYes").disabled = $("#heroBtnNo").disabled = x.locked;
}

function renderRecord() {
  const rows = [];
  for (const r of HIST) if (filter === "all" || r.kind === filter) for (const m of r.markets) rows.push({ r, m });
  const n = rows.length, yes = rows.filter((x) => x.m.outcome === "YES").length;
  $("#recStats").innerHTML = `${n} markets settled · ${pct(n ? yes / n : 0)} closed YES · keeper-posted marks since launch, earlier rounds rebuilt from Hyperliquid candles.`;
  $("#recBook").innerHTML = `<div class="bh"><span>CLOSE (UTC)</span><span>MARKET</span><span>STRIKE</span><span>OPEN</span><span>SETTLE</span><span>RESULT</span><span>SOURCE</span></div>` +
    rows.slice(0, shown).map(({ r, m }) => `<div class="br"><span>${day(r.close)} ${utc(r.close)} <span class="src">${r.kind === "hourly" ? "1H" : "1D"}</span></span><span class="asset" style="font-size:15px">${LABEL(m.asset)}</span><span>${fmtPx(m.strike)}</span><span>${fmtPx(m.open)}</span><span>${m.settlePx ? fmtPx(m.settlePx) : "—"}</span><span class="out ${m.outcome}">${m.outcome}</span><span class="src">${r.tx ? `<a href="https://elysiumscan.xyz/tx/${r.tx}" target="_blank" rel="noopener">on-chain ↗</a>` : r.src === "mark" ? "HL mark, keeper" : r.src === "1m" ? "HL 1m, keeper" : "HL candle"}</span></div>`).join("") +
    (n > shown ? `<button class="more" id="more">SHOW ${Math.min(30, n - shown)} MORE</button>` : "");
  const mb = $("#more"); if (mb) mb.onclick = () => { shown += 30; renderRecord(); };
}

function stats() {
  const fd = S.flashDone || [], bells = HIST.reduce((a, r) => a + r.markets.length, 0) + fd.reduce((a, r) => a + r.markets.length, 0);
  $("#stMarkets").textContent = S.rounds.reduce((a, r) => a + r.markets.length, 0);
  $("#stBells").textContent = bells.toLocaleString("en-US");
  const fr = S.rounds.find((r) => r.kind === "flash"); $("#stNext").textContent = fr ? utc(fr.close) + " UTC" : "—";
  const l = fd[0]; if (l) $("#stLast").innerHTML = l.markets.map((m) => `${LABEL(m.asset)} <b class="${m.outcome === "YES" ? "up" : "down"}">${m.outcome}</b>`).join(" · ");
}
function proof() { stats(); if ((S.flashDone || []).length) return;
  const n = S.rounds.reduce((a, r) => a + r.markets.length, 0);
  const hrs = HIST.filter((r) => r.kind === "hourly").length;
  $("#proof").innerHTML = `<b>${n}</b> markets open now · <b>${hrs}</b> hourly rounds on the record · marks live from Hyperliquid`;
}

async function load() {
  try {
    const r = await fetch("/api/state"); const d = await r.json();
    if (d.error) throw 0;
    S = d;
    if (S.book) { const u = "https://elysiumscan.xyz/address/" + S.book, t = S.book.slice(0, 8) + "…" + S.book.slice(-6);
      $("#bookAddr").innerHTML = `<a href="${u}" target="_blank" rel="noopener">${t} ↗</a>`; $("#trustBook").innerHTML = ` · <a href="${u}" target="_blank" rel="noopener">Verified contract ↗</a>`; }
    if (window.BRAND.ca) $("#trustCa").innerHTML = ` · CA <a href="https://dexscreener.com/elysium/${window.BRAND.ca}" target="_blank" rel="noopener">${window.BRAND.ca.slice(0, 6)}…${window.BRAND.ca.slice(-4)} ↗</a>`;
    $("#mcount").textContent = S.rounds.reduce((a, r) => a + r.markets.length, 0);
    paint();
  } catch { setTimeout(load, 4000); return; }
}
async function loadHist() { try { HIST = await (await fetch("/api/history")).json(); renderRecord(); if (S) proof(); } catch { setTimeout(loadHist, 5000); } }
function paint() {
  if (!S) return;
  renderBook("#bookFlash", S.rounds.find((r) => r.kind === "flash"));
  $("#flashBells").innerHTML = (S.flashDone || []).map((b) => `<div class="br"><span>${utc(b.close)} UTC</span>${b.markets.map((m) => `<span><b class="asset" style="font-size:14px">${LABEL(m.asset)}</b> ${fmtPx(m.settlePx)} vs ${fmtPx(m.strike)}</span><span class="out ${m.outcome}">${m.outcome}</span>`).join("")}</div>`).join("") || `<div class="group"><span>First bell in a few minutes.</span></div>`;
  renderBook("#bookHourly", S.rounds.find((r) => r.kind === "hourly"));
  renderBook("#bookDaily", S.rounds.find((r) => r.kind === "daily"));
  hero(); proof();
}
load(); loadHist();
setInterval(load, 10e3); setInterval(loadHist, 60e3);
setInterval(() => { if (!S) return; hero(); const g = document.querySelectorAll(".group span:last-child"); S.rounds.forEach((r, i) => { if (left0(r)) load(); const left = r.lock - Date.now(); if (g[i]) g[i].textContent = left > 0 ? "STAKES CLOSE IN " + cd(left) : "LOCKED · SETTLING AT " + utc(r.close); }); }, 1000);
setInterval(() => { heroIdx++; if (S) hero(); }, 7000);

const seen = new Set(); function left0(r) { if (Date.now() >= r.close && !seen.has(r.key)) { seen.add(r.key); return true; } return false; }
for (const b of document.querySelectorAll(".filters button")) b.onclick = () => { for (const o of document.querySelectorAll(".filters button")) o.setAttribute("aria-pressed", o === b); filter = b.dataset.f; shown = 30; renderRecord(); };

/* ---------- ticket ---------- */
let T = null;
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-side][data-k]"); if (!b || b.disabled) return;
  const r = S.rounds.find((x) => x.key === b.dataset.k), m = r?.markets.find((x) => x.asset === b.dataset.a && x.strike == b.dataset.s);
  if (!m) return;
  T = { r, m, side: b.dataset.side };
  $("#slipKind").textContent = `${r.kind.toUpperCase()} · SETTLES ${utc(r.close)} UTC`;
  $("#slipQ").textContent = `Will ${LABEL(m.asset)} close above ${fmtPx(m.strike)}?`;
  $("#slipMsg").textContent = "";
  slip(); $("#slip").showModal();
});
for (const b of document.querySelectorAll(".slip-side button")) b.onclick = () => { T.side = b.dataset.side; slip(); };
for (const b of document.querySelectorAll(".presets button")) b.onclick = () => { $("#slipAmt").value = b.dataset.a; slip(); };
$("#slipAmt").oninput = slip;
function slip() {
  if (!T) return;
  for (const b of document.querySelectorAll(".slip-side button")) b.classList.toggle("on", b.dataset.side === T.side);
  const x = enrich(T.r, T.m), a = +$("#slipAmt").value || 0, yes = T.side === "yes";
  const p = x.pool || { yes: 0, no: 0 };
  const y = p.yes + (yes ? a : 0), n = p.no + (yes ? 0 : a);
  const mult = multiple(y, n, yes);
  $("#slipPay").textContent = mult ? `${hype(a * mult)} (${mult.toFixed(2)}×)` : "Refund unless someone takes the other side";
  $("#slipFair").textContent = `${pct(yes ? x.fair : 1 - x.fair)} ${T.side.toUpperCase()}`;
  $("#slipLock").textContent = `${utc(T.r.lock)} UTC (${cd(T.r.lock - Date.now())})`;
  const ready = S.book && T.m.id !== undefined;
  $("#slipGo").disabled = !ready || a < 0.01;
  $("#slipGo").textContent = !ready ? "STAKING NOT OPEN YET" : user ? `PLACE ${T.side.toUpperCase()}` : "CONNECT & PLACE";
}
async function lib() { return viem ||= await import("https://esm.sh/viem@2.21.54"); }
async function connect() {
  if (!window.ethereum) { alert("No wallet found. Open in a browser with an EVM wallet."); return null; }
  const v = await lib();
  [user] = await window.ethereum.request({ method: "eth_requestAccounts" });
  try { await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x1863d" }] }); }
  catch { await window.ethereum.request({ method: "wallet_addEthereumChain", params: [{ chainId: "0x1863d", chainName: "Elysium", nativeCurrency: CHAIN.nativeCurrency, rpcUrls: CHAIN.rpcUrls.default.http }] }); }
  $("#connect").textContent = user.slice(0, 6) + "…" + user.slice(-4); $("#connect").classList.add("on");
  tickets();
  return v;
}
$("#connect").onclick = connect;
$("#slipGo").onclick = async () => {
  const msg = $("#slipMsg");
  try {
    const v = user ? await lib() : await connect(); if (!v) return;
    const w = v.createWalletClient({ chain: CHAIN, transport: v.custom(window.ethereum), account: user });
    const pub = v.createPublicClient({ chain: CHAIN, transport: v.http() });
    msg.textContent = "Confirm in your wallet…";
    const hash = await w.writeContract({ address: S.book, abi: ABI, functionName: "stake", args: [BigInt(T.m.id), T.side === "yes"], value: v.parseEther(String(+$("#slipAmt").value)) });
    msg.textContent = "Sent, waiting for Elysium…";
    await pub.waitForTransactionReceipt({ hash });
    msg.innerHTML = `Placed. <a href="https://elysiumscan.xyz/tx/${hash}" target="_blank" rel="noopener">View tx ↗</a>`;
    setTimeout(() => { load(); tickets(); }, 1500);
  } catch (e) { msg.textContent = (e.shortMessage || e.message || "Failed").slice(0, 140); }
};

async function tickets() {
  if (!user || !S?.book) return;
  const v = await lib(), pub = v.createPublicClient({ chain: CHAIN, transport: v.http() });
  const items = [];
  for (const r of [...S.rounds, ...HIST.slice(0, 60)]) for (const m of r.markets) if (m.id !== undefined) items.push({ r, m });
  const rows = (await Promise.all(items.map(async (it) => {
    const [no, yes, pay, done] = await Promise.all([0, 1].map((i) => pub.readContract({ address: S.book, abi: ABI, functionName: "stakes", args: [BigInt(it.m.id), user, BigInt(i)] }))
      .concat([pub.readContract({ address: S.book, abi: ABI, functionName: "payout", args: [BigInt(it.m.id), user] }), pub.readContract({ address: S.book, abi: ABI, functionName: "claimed", args: [BigInt(it.m.id), user] })]));
    return { ...it, no: Number(no) / 1e18, yes: Number(yes) / 1e18, pay: Number(pay) / 1e18, done };
  }))).filter((x) => x.no || x.yes);
  $("#positions").hidden = !rows.length; if (!rows.length) return;
  const claim = rows.filter((x) => x.pay && !x.done);
  $("#myBook").innerHTML = `<div class="group"><span>${rows.length} TICKETS</span><span>${claim.length ? `CLAIMABLE ${hype(claim.reduce((a, x) => a + x.pay, 0))}` : "NOTHING TO CLAIM YET"}</span></div>` +
    rows.map((x) => `<div class="br"><div class="asset">${LABEL(x.m.asset)}<small>${x.r.kind}</small></div><div class="q">Above <b>${fmtPx(x.m.strike)}</b> at ${utc(x.r.close)}</div><div class="dist">${x.yes ? `<span class="up">YES ${hype(x.yes)}</span>` : ""} ${x.no ? `<span class="down">NO ${hype(x.no)}</span>` : ""}</div><div class="odds">${x.m.outcome ? `<span class="out ${x.m.outcome}">${x.m.outcome}</span>` : "OPEN"}</div><div class="pool">${x.done ? "Claimed" : x.pay ? `Pays <b>${hype(x.pay)}</b>` : x.m.outcome ? "Lost" : "—"}</div><div></div></div>`).join("") +
    (claim.length ? `<button class="more" id="claimAll" style="color:var(--signal)">CLAIM ${hype(claim.reduce((a, x) => a + x.pay, 0))}</button>` : "");
  const c = $("#claimAll");
  if (c) c.onclick = async () => {
    const w = v.createWalletClient({ chain: CHAIN, transport: v.custom(window.ethereum), account: user });
    c.textContent = "CONFIRM IN WALLET…";
    try { const h = await w.writeContract({ address: S.book, abi: ABI, functionName: "claimMany", args: [claim.map((x) => BigInt(x.m.id))] }); await pub.waitForTransactionReceipt({ hash: h }); tickets(); }
    catch (e) { c.textContent = (e.shortMessage || "Failed").slice(0, 80); }
  };
}
