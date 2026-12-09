'use client';

/**
 * Intro / splash (owner change 2): the VCFO Suite logo is built on a white stage.
 * The three bars rise, the navy wing sweeps in, the orange tick is drawn, then the
 * word mark and the tagline "Connect. Control. Comply." appear. The mark comes from
 * `@/components/brand/vcfo-mark-shapes`, as on the landing. The timing frame of the
 * prototype `final-src/outer-shell.html` (`#vi`) is kept: a 7.0 s timeline, the fade
 * from 6.4 s and the 50 ms frame-clock cap.
 *
 * Shown ONCE per client: it plays when the portal shell has loaded and
 * `prefs.introSeen` is false, then `savePrefs({ introSeen: true })`
 * (client_portal_prefs.intro_seen_at). Never shown when
 * localStorage `vcfo.skipIntro` is '1' (I-07) or under prefers-reduced-motion
 * (skipped instantly, still marked seen). The app underneath is `inert` +
 * `aria-hidden` until the intro leaves; Skip / Esc jump to the finished logo.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LOGO_H, LOGO_W, MARK_BARS, MARK_CX, MARK_CY, MARK_NAVY, MARK_ORANGE, MARK_TICK, MARK_WING, TAG_BOX, TICK_ANGLE, TICK_FOOT, WORD_BOX } from '@/components/brand/vcfo-mark-shapes';
import { usePortal } from './PortalProvider';
import './css/credentials-intro.css';

const PLAYED_KEY = 'vcfo.introPlayed';
/** This browser already knows the intro was seen (mirrors prefs.introSeen), so no cover is needed while prefs load. */
const SEEN_KEY = 'vcfo.introSeen';

/** Could the intro play here, before prefs are known? */
function mayPlay(): boolean {
  try {
    if (localStorage.getItem('vcfo.skipIntro') === '1' || localStorage.getItem(SEEN_KEY) === '1' || sessionStorage.getItem(PLAYED_KEY) === '1') return false;
  } catch {
    /* private mode */
  }
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  } catch {
    /* old browser */
  }
  return true;
}

export function PortalIntro() {
  const { prefs, shell, savePrefs } = usePortal();
  const [show, setShow] = useState(false);
  /* SH-17: the prototype intro starts on a white stage at load — cover the app while prefs load
     when the intro may play, so the dashboard never flashes before it */
  const [cover, setCover] = useState(false);
  const decided = useRef(false);

  useLayoutEffect(() => {
    if (!decided.current && !prefs && mayPlay()) setCover(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- first mount only
  }, []);

  useEffect(() => {
    if (decided.current || !shell || !prefs) return;
    decided.current = true;
    setCover(false);
    if (prefs.introSeen) {
      try {
        localStorage.setItem(SEEN_KEY, '1');
      } catch {
        /* private mode */
      }
      return;
    }
    let off = false;
    try {
      off = localStorage.getItem('vcfo.skipIntro') === '1' || sessionStorage.getItem(PLAYED_KEY) === '1';
    } catch {
      /* private mode */
    }
    let reduce = false;
    try {
      reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      /* old browser */
    }
    if (off) return;
    if (reduce) {
      savePrefs({ introSeen: true });
      return;
    }
    setShow(true);
  }, [shell, prefs, savePrefs]);

  if (!show)
    return cover ? (
      <div className="cp-intro" aria-hidden="true">
        <div id="vi" />
      </div>
    ) : null;
  return (
    <IntroStage
      onDone={() => {
        try {
          sessionStorage.setItem(PLAYED_KEY, '1');
          localStorage.setItem(SEEN_KEY, '1');
        } catch {
          /* private mode */
        }
        savePrefs({ introSeen: true });
      }}
      onGone={() => setShow(false)}
    />
  );
}

function IntroStage({ onDone, onGone }: { onDone: () => void; onGone: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const cb = useRef({ onDone, onGone });
  cb.current = { onDone, onGone };

  useEffect(() => {
    const host = hostRef.current;
    const I = host?.querySelector<HTMLDivElement>('#vi');
    if (!host || !I) return;

    /* the app under the intro is inert until it leaves */
    const siblings = Array.from(host.parentElement?.children ?? []).filter((el) => el !== host) as HTMLElement[];
    const prevAria = siblings.map((el) => el.getAttribute('aria-hidden'));
    siblings.forEach((el) => {
      el.setAttribute('inert', '');
      el.setAttribute('aria-hidden', 'true');
    });
    const restoreApp = () =>
      siblings.forEach((el, i) => {
        el.removeAttribute('inert');
        const a = prevAria[i];
        if (a == null) el.removeAttribute('aria-hidden');
        else el.setAttribute('aria-hidden', a);
      });

    const DUR = 7.0;
    const END = 6.4; // the artifact's 7 s timeline; the fade starts at 6.4 s so the app is showing by ~7 s
    /** The mark is built in the middle of the logo, larger, then moves to its place in the lockup. */
    const LOGO_CX = LOGO_W / 2;
    const MARK_START = 1.25;
    const $ = <T extends Element = SVGElement>(id: string) => I.querySelector<T>(`#vi-${id}`)!;
    const skipBtn = $<HTMLButtonElement>('skip');
    const mark = $('mark');
    const bars = MARK_BARS.map((_, i) => $(`bar${i}`));
    const wingClipRect = $('wingClipRect');
    const tickClipRect = $('tickClipRect');
    const wordClipRect = $('wordClipRect');
    const tag = $('tag');
    let cur = 0;

    const clamp = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
    const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
    const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
    const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    const easeBack = (x: number) => {
      const c1 = 1.4;
      const c3 = c1 + 1;
      return x <= 0 ? 0 : 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    };
    const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

    function renderAt(t: number) {
      cur = t;
      const mv = easeInOut(seg(t, 3.9, 4.6));
      const pulse = 1 + Math.sin(Math.PI * seg(t, 3.45, 3.85)) * 0.04;
      const base = lerp(MARK_START, 1, mv);
      const sc = base * pulse;
      const tx = lerp(LOGO_CX - MARK_CX * MARK_START, 0, mv) + MARK_CX * (base - sc);
      const ty = MARK_CY - MARK_CY * sc;
      mark.setAttribute('transform', `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${sc.toFixed(4)})`);
      // A · Build up: each bar grows up from its foot, one after another
      MARK_BARS.forEach((b, i) => {
        const a = 0.35 + i * 0.6;
        const p = seg(t, a, a + 0.75);
        bars[i]!.setAttribute('transform', `translate(0 ${b.base}) scale(1 ${Math.max(0.001, easeBack(p)).toFixed(4)}) translate(0 ${-b.base})`);
        bars[i]!.setAttribute('opacity', clamp(p * 8).toFixed(3));
      });
      // B · the navy wing sweeps in from the left, then the orange tick is drawn up to its tip
      wingClipRect.setAttribute('width', (390 * easeInOut(seg(t, 2.2, 3.0))).toFixed(2));
      tickClipRect.setAttribute('width', (700 * easeOut(seg(t, 2.8, 3.45))).toFixed(2));
      // C · the word mark, then the tagline
      wordClipRect.setAttribute('width', (WORD_BOX.w * easeInOut(seg(t, 4.3, 5.2))).toFixed(2));
      const bp = easeOut(seg(t, 5.0, 5.6));
      tag.setAttribute('opacity', bp.toFixed(3));
      tag.setAttribute('transform', `translate(0 ${((1 - bp) * 16).toFixed(2)})`);
    }

    // wide = landscape screens; square = portrait screens (the CSS sizes the stage for each).
    function setLayout() {
      const name = innerWidth / Math.max(1, innerHeight) < 1.05 ? 'square' : 'wide';
      I!.classList.remove('wide', 'square');
      I!.classList.add(name);
      renderAt(cur);
    }

    let appReady = false;
    let ended = false;
    let gone = false;
    let raf = 0;
    let last = -1;
    let t = 0;
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    function fadeOut() {
      if (gone) return;
      gone = true;
      if (raf) cancelAnimationFrame(raf);
      const hadFocus = I!.contains(document.activeElement);
      restoreApp();
      I!.classList.add('out');
      cb.current.onDone();
      let done = false;
      function remove() {
        if (done) return;
        done = true;
        removeEventListener('resize', setLayout);
        document.removeEventListener('keydown', onKey);
        if (hadFocus) {
          const main = document.querySelector<HTMLElement>('.cp-page-host');
          main?.setAttribute('tabindex', '-1');
          main?.focus({ preventScroll: true });
        }
        cb.current.onGone();
      }
      I!.addEventListener('transitionend', remove, { once: true });
      timers.push(setTimeout(remove, 800));
    }
    function maybeLeave() {
      if (ended && appReady) fadeOut();
    }
    // show the finished logo; leave as soon as the first screen is ready (it almost always is by now)
    function finish() {
      if (ended) return;
      ended = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      renderAt(DUR);
      I!.classList.add('end');
      maybeLeave();
      timers.push(
        setTimeout(() => {
          appReady = true;
          maybeLeave();
        }, 12000),
      ); // never trap the user behind the intro
    }
    // frame clock: advances by real time but at most 50 ms per frame, so a busy main thread
    // (the app loading underneath) pauses the reveal instead of making it jump
    function tick(now: number) {
      if (last >= 0) t += Math.min(50, Math.max(0, now - last)) / 1000;
      last = now;
      if (t >= END) {
        finish();
        return;
      }
      renderAt(t);
      raf = requestAnimationFrame(tick);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault();
        finish();
      }
    }

    skipBtn.addEventListener('click', finish);
    document.addEventListener('keydown', onKey);
    addEventListener('resize', setLayout);
    setLayout();
    renderAt(0);
    raf = requestAnimationFrame(tick);
    // "ready" = the portal shell's first data has settled (the intro mounts only after it) → +150 ms
    timers.push(
      setTimeout(() => {
        appReady = true;
        maybeLeave();
      }, 150),
    );

    return () => {
      if (raf) cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      skipBtn.removeEventListener('click', finish);
      document.removeEventListener('keydown', onKey);
      removeEventListener('resize', setLayout);
      if (!gone) restoreApp();
    };
  }, []);

  return (
    <div className="cp-intro" ref={hostRef}>
      <div id="vi" className="wide">
        <svg id="vi-svg" viewBox="-60 -100 2120 815" role="img" aria-labelledby="vi-t vi-d">
          <title id="vi-t">VCFO Suite</title>
          <desc id="vi-d">
            Three orange bars rise, a navy wing and an orange tick join them into the VCFO Suite mark, then the name VCFO Suite and the line Connect.
            Control. Comply.
          </desc>
          <defs>
            <clipPath id="vi-wingClip">
              <rect id="vi-wingClipRect" x="-10" y="200" width="0" height="420" />
            </clipPath>
            <clipPath id="vi-tickClip">
              <rect id="vi-tickClipRect" x="-20" y="-130" width="0" height="170" transform={`translate(${TICK_FOOT.x} ${TICK_FOOT.y}) rotate(${TICK_ANGLE})`} />
            </clipPath>
            <clipPath id="vi-wordClip">
              <rect id="vi-wordClipRect" x={WORD_BOX.x} y={WORD_BOX.y} width="0" height={WORD_BOX.h} />
            </clipPath>
            <clipPath id="vi-tagClip">
              <rect x={TAG_BOX.x} y={TAG_BOX.y} width={TAG_BOX.w} height={TAG_BOX.h} />
            </clipPath>
          </defs>
          <g id="vi-mark">
            {MARK_BARS.map((b, i) => (
              <path key={b.d} id={`vi-bar${i}`} d={b.d} fill={MARK_ORANGE} opacity="0" />
            ))}
            <path d={MARK_WING} fill={MARK_NAVY} clipPath="url(#vi-wingClip)" />
            <path d={MARK_TICK} fill={MARK_ORANGE} clipPath="url(#vi-tickClip)" />
          </g>
          {/* The word mark and tagline come from the logo file itself, revealed through clips. */}
          <image href="/client-portal/vcfo-logo-on-white.webp" width={LOGO_W} height={LOGO_H} clipPath="url(#vi-wordClip)" />
          <g id="vi-tag" opacity="0">
            <image href="/client-portal/vcfo-logo-on-white.webp" width={LOGO_W} height={LOGO_H} clipPath="url(#vi-tagClip)" />
          </g>
        </svg>
        <button id="vi-skip" type="button" aria-label="Skip intro">
          Skip
        </button>
      </div>
    </div>
  );
}
