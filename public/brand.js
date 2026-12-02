/* Single brand config. Change name, ticker, colour, links and CA here only. */
window.BRAND={
  name:'HUNCH',
  ticker:'HUNCH',
  tagline:'Yes/no markets on Hyperliquid prices, settled at the mark.',
  accent:'#C6FF3D',
  x:'https://x.com/hunch_ely',
  github:'https://github.com/bigrceo/hunch',
  ca:'0x154cce601f02519cd213bd01ee6c6454a6838ad7', /* set by scripts/set-ca.sh */
  chain:'elysium'
};
/* mark: a line crossing a strike — above or below, nothing else */
window.BRAND.logo='<svg class="logo" viewBox="0 0 64 64" aria-hidden="true"><g fill="currentColor"><rect x="4" y="29" width="56" height="6"/><path d="M8 52 L26 16 L36 36 L54 8 L60 12 L36 48 L26 28 L14 56 Z"/></g></svg>';
(()=>{const b=window.BRAND,d=document;
const XI='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.9 1.2h3.7l-8 9.2L24 22.8h-7.4l-5.8-7.6-6.6 7.6H.5l8.6-9.8L0 1.2h7.6l5.2 6.9zm-1.3 19.5h2L6.5 3.2H4.3z"/></svg>';
const GI='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.7 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3"/></svg>';
const social=()=>(b.x?`<a href="${b.x}" target="_blank" rel="noopener" aria-label="On X">${XI}</a>`:'')+(b.github?`<a href="${b.github}" target="_blank" rel="noopener" aria-label="On GitHub">${GI}</a>`:'');
d.documentElement.style.setProperty('--signal',b.accent);
const apply=()=>{d.title=d.title.replace(/BRAND/g,b.name);
for(const el of d.querySelectorAll('[data-brand]'))el.textContent=b[el.dataset.brand]||el.textContent;
for(const el of d.querySelectorAll('.brand'))if(!el.querySelector('.logo'))el.insertAdjacentHTML('afterbegin',b.logo);
for(const el of d.querySelectorAll('[data-social]'))el.innerHTML=social();
for(const el of d.querySelectorAll('footer[data-site]'))el.innerHTML=`<div class="sf-brand"><p>${b.tagline}</p><p class="sf-ca">CA: ${b.ca?`<span>${b.ca}</span>`:'coming soon'}</p></div><nav class="sf-links" aria-label="Footer"><a href="/#hourly">Hourly</a><a href="/#daily">Daily</a><a href="/#record">Settlement record</a><a href="/#how">How it settles</a></nav><div class="sf-social" data-social>${social()}</div><p class="sf-small">Prices: Hyperliquid mark (HyperCore + HIP-3 xyz). Stakes: native HYPE on Elysium, chain 99901. Not financial advice.</p>`;};
d.readyState==='loading'?d.addEventListener('DOMContentLoaded',apply):apply();})();
