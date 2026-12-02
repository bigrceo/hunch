// Scroll reveal: elements rise and un-blur in as they enter, staggered per section.
(() => {
  const els = document.querySelectorAll(".rv");
  if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) { els.forEach((e) => e.classList.add("in")); return; }
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    const sib = [...e.target.parentElement.querySelectorAll(":scope > .rv")];
    e.target.style.transitionDelay = Math.min(sib.indexOf(e.target), 6) * 70 + "ms";
    e.target.classList.add("in"); io.unobserve(e.target);
  }), { rootMargin: "0px 0px -8% 0px" });
  els.forEach((e) => io.observe(e));
})();
