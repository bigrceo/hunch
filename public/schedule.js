// Shared by the worker (keeper) and the browser. Pure functions, no I/O.
export const HOURLY = ["BTC", "ETH", "HYPE"];
export const FLASH = ["BTC", "HYPE"];
export const MIN5 = 5 * 60e3;
export const DAILY_CORE = ["BTC", "ETH", "HYPE"];
export const DAILY_STOCKS = ["xyz:NVDA", "xyz:TSLA", "xyz:AAPL", "xyz:META", "xyz:SP500", "xyz:GOLD"];
export const LABEL = (a) => a.replace("xyz:", "");
export const HOUR = 3600e3, DAY = 86400e3;
export const LOCK = { flash: 60e3, hourly: 10 * 60e3, daily: 60 * 60e3 };

// A round number near `target` from the 1-2-2.5-5 ladder.
export function niceStep(target) {
  const k = Math.pow(10, Math.floor(Math.log10(target)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * k >= target) return m * k;
  return 10 * k;
}
export const roundTo = (p, s) => +(Math.round(p / s) * s).toPrecision(12);

// Strikes for a round, from the mark at the round's open.
// Hourly: one strike at the nearest round number (~0.2% grid) -> a real coin flip.
// Daily: crypto gets 3 strikes (below / at / above on a ~1% grid), stocks one.
export function strikesFor(kind, asset, mark) {
  if (kind === "flash") return [roundTo(mark, niceStep(mark * 0.0003))];
  if (kind === "hourly") return [roundTo(mark, niceStep(mark * 0.002))];
  const s = niceStep(mark * 0.01), mid = roundTo(mark, s);
  return asset.startsWith("xyz:") ? [mid] : [roundTo(mid - 2 * s, s), mid, roundTo(mid + 2 * s, s)];
}

export function roundOf(kind, t = Date.now()) {
  const len = kind === "flash" ? MIN5 : kind === "hourly" ? HOUR : DAY;
  const start = Math.floor(t / len) * len;
  return { kind, start, close: start + len, lock: start + len - LOCK[kind], key: `${kind}:${start}` };
}
export const assetsFor = (kind) => (kind === "flash" ? FLASH : kind === "hourly" ? HOURLY : [...DAILY_CORE, ...DAILY_STOCKS]);

// Fair probability the mark closes above K: driftless lognormal with annualised vol.
const erf = (x) => { const s = Math.sign(x); x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x);
  return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)); };
export const ncdf = (x) => 0.5 * (1 + erf(x / Math.SQRT2));
export function fairYes(mark, strike, vol, msLeft) {
  if (msLeft <= 0) return mark > strike ? 1 : 0;
  const T = msLeft / (365 * DAY), sd = Math.max(vol, 0.05) * Math.sqrt(T);
  return ncdf((Math.log(mark / strike) - sd * sd / 2) / sd);
}
export function realizedVol(closes, perYear) {
  const r = []; for (let i = 1; i < closes.length; i++) r.push(Math.log(closes[i] / closes[i - 1]));
  if (r.length < 2) return 0.6;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  return Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1) * perYear);
}
// Parimutuel payout multiple for a side (2% fee on the losing pool), null if empty book.
export function multiple(yesPool, noPool, yes) {
  const win = yes ? yesPool : noPool, lose = yes ? noPool : yesPool;
  if (!win || !lose) return null;
  return 1 + (lose * 0.98) / win;
}
export const fmtPx = (p) => p >= 1000 ? p.toLocaleString("en-US", { maximumFractionDigits: 0 }) : p >= 10 ? p.toLocaleString("en-US", { maximumFractionDigits: 2 }) : p.toLocaleString("en-US", { maximumFractionDigits: 4 });
