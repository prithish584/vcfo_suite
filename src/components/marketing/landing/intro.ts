/**
 * The landing's logo reveal. It builds one SVG overlay from static markup (no script tags) and
 * removes it when it ends. The SVG uses the logo file's own coordinates (2000 x 615), so the
 * finished lockup lines up with the nav logo image it glides into.
 */

/** The VCFO Suite mark, traced from public/landing/vcfo-logo-on-white.webp. */
const BARS = [
  { d: "M429,158 L334,224 L334,326 L378,381 L429,344Z", base: 381 },
  { d: "M544,79 L449,144 L449,333 L544,272Z", base: 333 },
  { d: "M664,1 L565,65 L565,260 L664,199Z", base: 260 },
];
const WING = "M286,598 L370,395 C292,275 142,209 1,226 C104,344 193,473 286,598Z";
const TICK = "M774,150 L378,403 L371,397 L288,599 L297,612 L300,613Z";
/** The tick runs from its foot (293, 606) up to its tip (774, 150): 663 units at -43.5 degrees. */
const TICK_FOOT = "293 606";
const TICK_ANGLE = -43.5;
/** Where the mark sits inside the logo, and how much bigger it starts in the middle of the stage. */
const MARK_CX = 388, MARK_CY = 307, LOGO_CX = 1000, MARK_START = 1.25;

/**
 * The opening beat of the landing: the three bars rise, the navy wing sweeps in, the orange tick
 * is drawn, then the word mark and the tagline appear and the lockup glides into the nav logo.
 * About 3.5 s; any input skips it. Returns a cleanup that stops it at once.
 */
export function playIntro(opts: { root: HTMLElement; hero: HTMLElement; navImg: HTMLElement; release: () => void; finish: () => void }) {
  const { root, hero, navImg, release, finish } = opts;
  const NS = "http://www.w3.org/2000/svg";
  // The nav shows the logo file that suits the current theme (LP-01); the intro draws the same one.
  const src = navImg.getAttribute("src") || "/landing/vcfo-logo-on-white.webp";
  const wrap = document.createElement("div");
  wrap.id = "reveal";
  wrap.setAttribute("aria-hidden", "true");
  wrap.innerHTML =
    '<svg id="rv-svg" viewBox="-60 -100 2120 815" xmlns="' + NS + '">' +
    '<defs><clipPath id="rv-wingClip"><rect id="rv-wingClipRect" x="-10" y="200" width="0" height="420"/></clipPath>' +
    '<clipPath id="rv-tickClip"><rect id="rv-tickClipRect" x="-20" y="-130" width="0" height="170" transform="translate(' + TICK_FOOT + ") rotate(" + TICK_ANGLE + ')"/></clipPath>' +
    '<clipPath id="rv-wordClip"><rect id="rv-wordClipRect" x="730" y="200" width="0" height="215"/></clipPath>' +
    '<clipPath id="rv-tagClip"><rect x="680" y="435" width="1320" height="70"/></clipPath></defs>' +
    '<g id="rv-lockup"><rect width="2000" height="615" fill="none"/><g id="rv-mark">' +
    BARS.map((b, i) => '<path id="rv-bar' + i + '" class="or" opacity="0" d="' + b.d + '"/>').join("") +
    '<path class="nv" clip-path="url(#rv-wingClip)" d="' + WING + '"/>' +
    '<path class="or" clip-path="url(#rv-tickClip)" d="' + TICK + '"/></g>' +
    '<image id="rv-word" clip-path="url(#rv-wordClip)" width="2000" height="615"/>' +
    '<g id="rv-tag" opacity="0"><image id="rv-tagImg" clip-path="url(#rv-tagClip)" width="2000" height="615"/></g>' +
    "</g></svg>";
  root.appendChild(wrap);
  // The intro is placed in the landing root's coordinates (it is absolute, not fixed), so it sits
  // over the hero only and never shows further down the page, for example in a full-page capture.
  const place = () => {
    const r = hero.getBoundingClientRect();
    const base = root.getBoundingClientRect();
    const top = Math.max(0, r.top);
    const h = Math.min(r.bottom, innerHeight) - top;
    wrap.style.left = r.left - base.left + "px";
    wrap.style.top = top - base.top + "px";
    wrap.style.width = r.width + "px";
    wrap.style.height = Math.max(240, h) + "px";
  };
  place();
  const $ = (id: string) => wrap.querySelector("#rv-" + id) as SVGElement;
  const svg = $("svg") as SVGSVGElement;
  const lockup = $("lockup");
  const mark = $("mark");
  const bars = BARS.map((_, i) => $("bar" + i));
  const wingClipRect = $("wingClipRect");
  const tickClipRect = $("tickClipRect");
  const wordClipRect = $("wordClipRect");
  const tag = $("tag");
  $("word").setAttribute("href", src);
  $("tagImg").setAttribute("href", src);
  let cur = 0;
  const DUR = 7.0, SPEED = 1.6;
  const clamp = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
  const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
  const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const easeBack = (x: number) => {
    const c1 = 1.4, c3 = c1 + 1;
    return x <= 0 ? 0 : 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  };
  const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
  const renderAt = (t: number) => {
    cur = t;
    // The mark is built large in the middle of the stage, then moves to its place in the lockup.
    const mv = easeInOut(seg(t, 2.9, 3.6));
    const pulse = 1 + Math.sin(Math.PI * seg(t, 2.45, 2.85)) * 0.04;
    const sc = lerp(MARK_START, 1, mv) * pulse;
    const tx = lerp(LOGO_CX - MARK_CX * MARK_START, 0, mv) + MARK_CX * (lerp(MARK_START, 1, mv) - sc);
    const ty = MARK_CY - MARK_CY * sc;
    mark.setAttribute("transform", `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${sc.toFixed(4)})`);
    BARS.forEach((b, i) => {
      const a = 0.3 + i * 0.4, p = seg(t, a, a + 0.7);
      bars[i].setAttribute("transform", `translate(0 ${b.base}) scale(1 ${Math.max(0.001, easeBack(p)).toFixed(4)}) translate(0 ${-b.base})`);
      bars[i].setAttribute("opacity", clamp(p * 8).toFixed(3));
    });
    wingClipRect.setAttribute("width", (390 * easeInOut(seg(t, 1.4, 2.1))).toFixed(2));
    tickClipRect.setAttribute("width", (700 * easeOut(seg(t, 1.9, 2.5))).toFixed(2));
    wordClipRect.setAttribute("width", (1280 * easeInOut(seg(t, 3.3, 4.2))).toFixed(2));
    const bp = easeOut(seg(t, 4.0, 4.6));
    tag.setAttribute("opacity", bp.toFixed(3));
    tag.setAttribute("transform", `translate(0 ${((1 - bp) * 16).toFixed(2)})`);
  };
  renderAt(cur);
  let raf = 0;
  let last = -1;
  let t = 0;
  let done = false;
  let cancelled = false;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const later = (f: () => void, ms: number) => timers.push(setTimeout(f, ms));
  const EVENTS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
  const skip = () => glide(true);
  const onResize = () => place();
  const unlisten = () => {
    EVENTS.forEach((ev) => removeEventListener(ev, skip, true));
    removeEventListener("resize", onResize);
  };
  function glide(fast: boolean) {
    if (done) return;
    done = true;
    if (raf) cancelAnimationFrame(raf);
    renderAt(DUR);
    unlisten();
    const o = svg.getBoundingClientRect(), r = lockup.getBoundingClientRect(), n = navImg.getBoundingClientRect();
    const k = n.height / Math.max(1, r.height);
    const tx = n.left - o.left - k * (r.left - o.left), ty = n.top - o.top - k * (r.top - o.top);
    later(release, fast ? 60 : 260);
    wrap.classList.add("glide");
    if (fast) wrap.classList.add("fast");
    requestAnimationFrame(() => {
      svg.style.transform = `translate(${tx.toFixed(1)}px,${ty.toFixed(1)}px) scale(${k.toFixed(4)})`;
    });
    later(
      () => {
        finish();
        wrap.classList.add("gone");
        later(() => wrap.remove(), 220);
        if ("scrollRestoration" in history) history.scrollRestoration = "auto";
      },
      fast ? 340 : 740,
    );
  }
  const tick = (now: number) => {
    if (cancelled) return;
    if (last >= 0) t += (Math.min(50, Math.max(0, now - last)) / 1000) * SPEED;
    last = now;
    if (t >= 5.0) {
      renderAt(DUR);
      later(() => glide(false), 280);
      return;
    }
    renderAt(t);
    raf = requestAnimationFrame(tick);
  };
  EVENTS.forEach((ev) => addEventListener(ev, skip, { capture: true, passive: true }));
  addEventListener("resize", onResize);
  const go = () => {
    if (cancelled) return;
    renderAt(0);
    raf = requestAnimationFrame(tick);
  };
  // The word mark is the nav logo file, so it is usually cached; wait at most 400 ms for it.
  const img = new Image();
  img.src = src;
  Promise.race([img.decode(), new Promise((r) => setTimeout(r, 400))])
    .catch(() => undefined)
    .then(go);
  return () => {
    cancelled = true;
    if (raf) cancelAnimationFrame(raf);
    timers.forEach(clearTimeout);
    unlisten();
    wrap.remove();
  };
}
