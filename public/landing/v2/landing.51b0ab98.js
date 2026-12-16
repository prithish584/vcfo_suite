/* VCFO Suite landing (Ishwar's design). Loaded by LandingScript after the page is on screen. */
(function(){

(() => {
  const root = document.documentElement;
  root.classList.add('js');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TAU = Math.PI * 2, RAD = Math.PI / 180;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t * t * (3 - 2 * t);
  const seg = (p, a, b) => clamp((p - a) / (b - a));
  const tok = n => getComputedStyle(root).getPropertyValue(n).trim();
  const COL = { navy: tok('--navy'), navy2: tok('--navy-2'), navy3: tok('--navy-3'), paper: tok('--paper'), muted: tok('--muted'), blue: tok('--blue'), amber: tok('--amber'), signal: tok('--signal'), green: tok('--green') };
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')'; };
  const SANS = "'Public Sans', system-ui, sans-serif", MONOF = "'IBM Plex Mono', ui-monospace, Menlo, monospace", DISP = "'Public Sans', system-ui, sans-serif";
  const F = (wt, px, fam) => wt + ' ' + px.toFixed(1) + 'px ' + fam;
  function txt(c, str, x, y, font, color, align) { c.font = font; c.fillStyle = color; c.textAlign = align || 'left'; c.textBaseline = 'middle'; c.fillText(str, x, y); }
  function rr(c, x, y, w, h, r) {
    c.beginPath();
    if (c.roundRect) c.roundRect(x, y, w, h, r);
    else { c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  }
  function fit(cv) {
    const r = cv.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.round(r.width * d), H = Math.round(r.height * d);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0);
    return { c, w: r.width, h: r.height, box: r };
  }
  // the pointer's leader: out of the drawing, along, then into the caption's pip row
  function leader(c, x, y, ax, ay) {
    c.strokeStyle = COL.signal; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, y);
    if (x < ax - 30) { c.lineTo(ax - 26, y); c.lineTo(ax - 26, ay); }
    else c.lineTo(x, ay);
    c.lineTo(Math.max(x, ax + 16), ay); c.stroke();
    c.beginPath(); c.arc(x, y, 3.5, 0, TAU); c.fillStyle = COL.signal; c.fill();
  }

  /* ---------- scroll engine ---------- */
  const navEl = document.querySelector('.nav');
  const scenes = [];
  function addScene(name, setup) {
    const el = document.querySelector('[data-scene="' + name + '"]');
    if (!el) return;
    const s = { el, stage: el.querySelector('.stage'), cv: el.querySelector('canvas'), capBox: el.querySelector('.caps'), p: 0, shown: 0 };
    s.render = setup(s);
    s.caps = [...el.querySelectorAll('.cap')]; s.pips = [...el.querySelectorAll('.pips i')];
    scenes.push(s);
  }
  function setActive(s, i) {
    if (s.shown === i || !s.caps) return;
    s.shown = i;
    s.caps.forEach((n, j) => n.classList.toggle('is-on', j === i));
    s.pips.forEach((n, j) => { n.classList.toggle('is-on', j === i); n.classList.toggle('is-done', j < i); });
  }
  // continuous step position: rests on each key, travels in the middle of the gap
  function along(p, keys) {
    const n = keys.length - 1;
    if (p <= keys[0]) return 0;
    for (let i = 0; i < n; i++) if (p <= keys[i + 1]) { const d = keys[i + 1] - keys[i]; return i + ease(seg(p, keys[i] + d * 0.28, keys[i] + d * 0.72)); }
    return n;
  }
  function layout(s) {
    const o = fit(s.cv), cr = s.capBox.getBoundingClientRect();
    o.c.clearRect(0, 0, o.w, o.h);
    o.wide = o.w >= 820; o.capL = cr.left - o.box.left; o.capT = cr.top - o.box.top;
    o.ax = o.capL - 22; o.ay = o.capT + 1;
    return o;
  }

  /* ---------- stages 1 and 2: a reading frame follows one document ---------- */
  addScene('flow', s => {
    const LANES = ['CLIENT', 'FIRM', 'MCA'], BH = 1.04, NW = 0.27, NH = 0.108;
    const lx = i => (i * 2 + 1) / 6, ry = r => 0.155 + r * 0.185;
    // lane, row, line 1, line 2. The order is the document's path.
    const N = [
      [0, 0, 'Company details', 'one questionnaire'], [1, 0, 'Firm reviews', ''],
      [1, 1, 'Board resolution', 'drafted from the answers'], [0, 1, 'Signed, uploaded', 'on letterhead'],
      [1, 2, 'Name application', 'RUN, Part A'], [2, 2, 'Name approved', 'held for 20 days'],
      [1, 3, 'MOA, AOA, DIR-2', 'INC-9, declarations'], [0, 3, 'Signed with DSC', 'each director'],
      [1, 4, 'SPICe+ Part B', 'with AGILE-PRO-S'], [2, 4, 'Certificate', 'of Incorporation']
    ];
    const ctr = j => [lx(N[j][0]), ry(N[j][1])];
    const mid = i => (lx(N[2 * i][0]) + lx(N[2 * i + 1][0])) / 2;
    const KEYS = [0.07, 0.235, 0.4, 0.565, 0.73], HOLD = 0.05;
    return p => {
      const { c, w, h, wide, capL, capT, ax, ay } = layout(s);
      let BW, bx, by;
      if (wide) { const free = capL - 40; BW = Math.min(free - 92, h * 0.88 / BH); bx = (free - BW) / 2 - 6; by = (h - BW * BH) / 2; }
      else { const free = capT - 26; BW = Math.min(w - 28, free / BH); bx = (w - BW) / 2; by = 10 + (free - BW * BH) / 2; }
      const X = u => bx + u * BW, Y = v => by + v * BW;
      // where the document is on its path (0..9), and which row the frame reads
      let sPos = 9, row = 4;
      if (p <= KEYS[0] - HOLD) { sPos = 0; row = 0; }
      else for (let i = 0; i < 5; i++) {
        if (p <= KEYS[i] + HOLD) { sPos = 2 * i + ease(seg(p, KEYS[i] - HOLD, KEYS[i] + HOLD)); row = i; break; }
        if (i < 4 && p < KEYS[i + 1] - HOLD) { const u = ease(seg(p, KEYS[i] + HOLD, KEYS[i + 1] - HOLD)); sPos = 2 * i + 1 + u; row = i + u; break; }
      }
      const e = ease(seg(p, 0.82, 0.94));
      setActive(s, Math.round(row));
      const k = Math.min(Math.floor(sPos), 8), du = sPos - k, A = ctr(k), B = ctr(k + 1);
      const dx = lerp(A[0], B[0], du), dy = lerp(A[1], B[1], du);
      const r0 = Math.min(Math.floor(row), 3), ru = row - r0;
      const fx = lerp(lerp(mid(r0), mid(r0 + 1), ru), 0.5, e), fy = lerp(lerp(ry(r0), ry(r0 + 1), ru), BH / 2, e);
      const fw = lerp(0.345, 0.47, e), fh = lerp(0.098, BH / 2 - 0.02, e);
      const f1 = F(500, Math.max(9, BW * 0.0215), SANS), f2 = F(400, Math.max(8, BW * 0.0165), MONOF), f3 = F(500, Math.max(9, BW * 0.018), MONOF);
      const showSub = BW >= 430;

      function board(lit) {
        if (lit) { c.fillStyle = rgba(COL.blue, 0.06); c.fillRect(X(1 / 3), Y(0), BW / 3, BW * BH); }
        for (let i = 0; i < 3; i++) txt(c, LANES[i], X(lx(i)), Y(0.05), f3, rgba(COL.paper, lit ? 0.95 : 0.55), 'center');
        c.strokeStyle = rgba(COL.paper, 0.18); c.lineWidth = 1; c.setLineDash([3, 5]);
        c.beginPath(); c.moveTo(X(1 / 3), Y(0.02)); c.lineTo(X(1 / 3), Y(BH - 0.02)); c.moveTo(X(2 / 3), Y(0.02)); c.lineTo(X(2 / 3), Y(BH - 0.02)); c.stroke();
        c.strokeStyle = rgba(COL.paper, lit ? 0.5 : 0.26); c.beginPath();
        N.forEach((n, j) => { const q = ctr(j); j ? c.lineTo(X(q[0]), Y(q[1])) : c.moveTo(X(q[0]), Y(q[1])); }); c.stroke(); c.setLineDash([]);
        c.strokeStyle = rgba(COL.signal, lit ? 1 : 0.6); c.lineWidth = lit ? 2 : 1.5; c.beginPath();
        for (let j = 0; j <= k; j++) { const q = ctr(j); j ? c.lineTo(X(q[0]), Y(q[1])) : c.moveTo(X(q[0]), Y(q[1])); }
        c.lineTo(X(dx), Y(dy)); c.stroke();
        N.forEach((n, j) => {
          const q = ctr(j), x = X(q[0] - NW / 2), y = Y(q[1] - NH / 2);
          const reached = sPos >= j - 0.001, done = sPos >= (j % 2 ? j : j + 1) - 0.001;
          rr(c, x, y, NW * BW, NH * BW, 8);
          c.fillStyle = lit ? COL.navy3 : COL.navy2; c.fill();
          c.strokeStyle = lit ? (reached ? COL.blue : rgba(COL.paper, 0.55)) : rgba(COL.paper, reached ? 0.4 : 0.2); c.lineWidth = lit ? 1.5 : 1; c.stroke();
          const two = showSub && n[3];
          txt(c, n[2], X(q[0]), Y(q[1]) - (two ? BW * 0.015 : 0), f1, rgba(COL.paper, lit ? 1 : (reached ? 0.66 : 0.42)), 'center');
          if (two) txt(c, n[3], X(q[0]), Y(q[1]) + BW * 0.021, f2, rgba(COL.muted, lit ? 1 : 0.55), 'center');
          if (done) {
            const bxp = x + NW * BW - 2, byp = y + 2, br = Math.max(6, BW * 0.014);
            c.beginPath(); c.arc(bxp, byp, br, 0, TAU); c.fillStyle = lit ? COL.green : COL.navy2; c.fill();
            c.strokeStyle = lit ? COL.green : rgba(COL.green, 0.7); c.lineWidth = 1; c.stroke();
            c.beginPath(); c.moveTo(bxp - br * 0.45, byp); c.lineTo(bxp - br * 0.1, byp + br * 0.38); c.lineTo(bxp + br * 0.5, byp - br * 0.36);
            c.strokeStyle = lit ? COL.navy : COL.green; c.lineWidth = 1.5; c.stroke();
          }
        });
        // the document itself
        if (!lit) { c.beginPath(); c.arc(X(dx), Y(dy), 4, 0, TAU); c.fillStyle = COL.signal; c.fill(); return; }
        // it rides on the top-left corner of the box it is in, so the box's name stays readable
        const gx = X(dx - NW * 0.4), gy = Y(dy - NH * 0.5), gs = Math.max(8, BW * 0.026);
        c.beginPath(); c.moveTo(gx - gs * 0.78, gy - gs); c.lineTo(gx + gs * 0.3, gy - gs); c.lineTo(gx + gs * 0.78, gy - gs * 0.5); c.lineTo(gx + gs * 0.78, gy + gs); c.lineTo(gx - gs * 0.78, gy + gs); c.closePath();
        c.fillStyle = COL.signal; c.fill();
        c.strokeStyle = COL.navy; c.lineWidth = 1.5; c.beginPath();
        for (let j = 0; j < 3; j++) { c.moveTo(gx - gs * 0.42, gy - gs * 0.25 + j * gs * 0.36); c.lineTo(gx + gs * 0.42, gy - gs * 0.25 + j * gs * 0.36); }
        c.stroke();
      }
      function certificate() {
        const W = BW * 0.86, H = BW * (BH - 0.1), x = X(0.5) - W / 2, y = Y(BH / 2) - H / 2, mx = x + W / 2;
        rr(c, x, y, W, H, 10); c.fillStyle = COL.navy2; c.fill(); c.strokeStyle = COL.paper; c.lineWidth = 1.5; c.stroke();
        rr(c, x + 9, y + 9, W - 18, H - 18, 5); c.strokeStyle = rgba(COL.blue, 0.7); c.lineWidth = 1; c.stroke();
        c.beginPath(); c.arc(mx, y + H * 0.12, W * 0.05, 0, TAU); c.moveTo(mx + W * 0.034, y + H * 0.12); c.arc(mx, y + H * 0.12, W * 0.034, 0, TAU); c.strokeStyle = COL.amber; c.stroke();
        txt(c, 'CERTIFICATE OF', mx, y + H * 0.225, F(600, W * 0.045, DISP), COL.paper, 'center');
        txt(c, 'INCORPORATION', mx, y + H * 0.29, F(700, W * 0.075, DISP), COL.paper, 'center');
        c.beginPath(); c.moveTo(x + W * 0.1, y + H * 0.355); c.lineTo(x + W * 0.9, y + H * 0.355); c.strokeStyle = rgba(COL.paper, 0.3); c.stroke();
        const bs = W * 0.8 / 21 - 3;
        [['CIN', 21], ['PAN', 10], ['TAN', 10]].forEach((r, i) => {
          const yy = y + H * (0.42 + i * 0.115);
          txt(c, r[0], x + W * 0.1, yy, F(500, Math.max(9, W * 0.03), MONOF), COL.amber, 'left');
          c.strokeStyle = rgba(COL.blue, 0.85); c.lineWidth = 1;
          for (let j = 0; j < r[1]; j++) c.strokeRect(x + W * 0.1 + j * (bs + 3), yy + H * 0.025, bs, bs);
        });
        txt(c, 'ISSUED BY MCA', x + W * 0.1, y + H * 0.84, F(500, Math.max(9, W * 0.028), MONOF), COL.muted, 'left');
        c.save(); c.translate(x + W * 0.68, y + H * 0.83); c.rotate(-0.1);
        rr(c, -W * 0.21, -H * 0.062, W * 0.42, H * 0.124, 6); c.strokeStyle = COL.signal; c.lineWidth = 2; c.stroke();
        txt(c, 'DAY 0', 0, -H * 0.014, F(700, W * 0.062, DISP), COL.signal, 'center');
        txt(c, 'EVERY CLOCK STARTS TODAY', 0, H * 0.034, F(500, Math.max(7, W * 0.021), MONOF), COL.signal, 'center');
        c.restore();
      }

      c.globalAlpha = 1 - e; board(false); c.globalAlpha = 1;
      const LX = X(fx), LY = Y(fy), lw = fw * BW, lh = fh * BW, mag = lerp(1.1, 1, e), rad = 14;
      c.save();
      rr(c, LX - lw, LY - lh, lw * 2, lh * 2, rad); c.clip();
      c.fillStyle = COL.navy; c.fillRect(LX - lw, LY - lh, lw * 2, lh * 2);
      c.translate(LX, LY); c.scale(mag, mag); c.translate(-LX, -LY);
      if (e < 1) { c.globalAlpha = 1 - e; board(true); }
      if (e > 0) { c.globalAlpha = e; certificate(); }
      c.restore();
      rr(c, LX - lw, LY - lh, lw * 2, lh * 2, rad); c.strokeStyle = COL.paper; c.lineWidth = 1.5; c.stroke();
      // corner marks, like a reading frame laid on a register
      c.strokeStyle = COL.signal; c.lineWidth = 2; c.beginPath();
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const qx = LX + sx * (lw + 7), qy = LY + sy * (lh + 7);
        c.moveTo(qx - sx * 16, qy); c.lineTo(qx, qy); c.lineTo(qx, qy - sy * 16);
      }
      c.stroke();
      if (wide) leader(c, LX + lw + 7, LY, ax, ay);
      else { c.strokeStyle = COL.signal; c.lineWidth = 1.5; c.beginPath(); c.moveTo(Math.max(capL + 1, LX - lw - 7), LY + lh + 7); c.lineTo(capL + 1, LY + lh + 7); c.lineTo(capL + 1, capT - 12); c.stroke(); }
    };
  });

  /* ---------- stage 3: the 45-day clock against the statutory limits ---------- */
  addScene('clock', s => {
    const DAYS = [0, 7, 15, 30, 45];
    const NAMES = ['Certificate', 'Bank account', 'First board meeting', 'Share certificates', 'FC-GPR, INC-20A'];
    // name, short name, clock starts, legal limit, the firm's target day, the law in words
    const LAW = [
      ['Bank account, letterhead, name board', 'Bank account', 0, 30, 7, '30 days'],
      ['First board meeting', 'Board meeting', 0, 30, 15, '30 days'],
      ['Share certificates, SH-1', 'SH-1', 0, 60, 30, '60 days'],
      ['FC-GPR to the RBI', 'FC-GPR', 30, 60, 45, '30 days after allotment'],
      ['INC-20A, commencement', 'INC-20A', 0, 180, 45, '180 days']
    ];
    const KEYS = [0.05, 0.24, 0.43, 0.62, 0.8];
    return p => {
      const { c, w, h, wide, capL, capT, ax, ay } = layout(s);
      const x0 = wide ? Math.max(40, w * 0.05) : 20, x1 = wide ? capL - 72 : w - 20, W = x1 - x0;
      const top = wide ? h * 0.1 : 12, bottom = wide ? h * 0.92 : capT - 20;
      const f = along(p, KEYS), i = Math.min(Math.floor(f), 3), day = lerp(DAYS[i], DAYS[i + 1], f - i);
      const zoom = ease(seg(p, 0.86, 0.97)), span = lerp(48, 190, zoom), X = d => x0 + d / span * W;
      setActive(s, Math.round(f));
      const big = wide ? Math.min(h * 0.16, 140) : 56;
      const rowH = Math.min(wide ? 44 : 30, (bottom - top - big - (wide ? 190 : 120)) / 5), flag = wide ? 1 : 0.5;
      // readout
      txt(c, 'DAY', x0, top + 6, F(500, 12, MONOF), COL.amber, 'left');
      txt(c, String(Math.round(day)).padStart(2, '0'), x0 - big * 0.05, top + 20 + big * 0.5, F(700, big, DISP), COL.paper, 'left');
      const nx = x0 + big * 1.42, fs = wide ? 15 : 12;
      txt(c, 'The firm closes all eleven steps in about 45.', nx, top + 20 + big * 0.36, F(400, fs, SANS), COL.paper, 'left');
      txt(c, 'The law allows up to 180.', nx, top + 20 + big * 0.36 + fs * 1.6, F(400, fs, SANS), zoom > 0.5 ? COL.amber : COL.muted, 'left');
      // ruler
      const ry = top + 20 + big + (wide ? 116 : 64);
      c.strokeStyle = rgba(COL.paper, 0.4); c.lineWidth = 1; c.beginPath(); c.moveTo(x0, ry); c.lineTo(x1, ry);
      for (let d = 0; d <= span; d++) { const major = d % 5 === 0; if (!major && zoom > 0.4) continue; c.moveTo(X(d), ry); c.lineTo(X(d), ry + (d % 30 === 0 ? 13 : major ? 9 : 5)); }
      c.stroke();
      for (const d of [60, 90, 120, 150, 180]) if (X(d) <= x1 + 1) txt(c, String(d), X(d), ry + 25, F(400, 11, MONOF), rgba(COL.muted, zoom), 'center');
      // milestones
      DAYS.forEach((d, k) => {
        const x = X(d), hit = day >= d - 0.01, up = (k % 2 ? 36 : 78) * flag * (1 - zoom), right = k === 4;
        c.strokeStyle = rgba(COL.paper, hit ? 0.8 : 0.3); c.lineWidth = 1; c.beginPath(); c.moveTo(x, ry); c.lineTo(x, ry - up); c.stroke();
        c.beginPath(); c.arc(x, ry, 5, 0, TAU); c.fillStyle = hit ? COL.signal : COL.navy; c.fill(); c.strokeStyle = hit ? COL.signal : rgba(COL.paper, 0.6); c.stroke();
        const al = (1 - zoom) * (hit ? 1 : 0.55), tx = x + (right ? -7 : 7), an = right ? 'right' : 'left';
        if (al > 0.01) {
          txt(c, 'DAY ' + d, tx, ry - up + 7, F(500, 11, MONOF), rgba(COL.amber, al), an);
          if (wide) txt(c, NAMES[k], tx, ry - up - 11, F(500, 14, SANS), rgba(COL.paper, al), an);
        }
      });
      if (zoom > 0.01) {
        c.save(); c.globalAlpha = zoom;
        const xa = X(0), xb = X(45), yb = ry - 22;
        c.strokeStyle = COL.amber; c.lineWidth = 1.5; c.beginPath(); c.moveTo(xa, yb + 6); c.lineTo(xa, yb); c.lineTo(xb, yb); c.lineTo(xb, yb + 6); c.stroke();
        txt(c, 'ABOUT 45 DAYS', xa, yb - 14, F(500, 11, MONOF), COL.amber, 'left');
        if (X(180) <= x1 + 1) { c.strokeStyle = rgba(COL.paper, 0.6); c.lineWidth = 1; c.beginPath(); c.moveTo(X(180), ry); c.lineTo(X(180), yb); c.stroke(); txt(c, 'DAY 180, THE LAST LIMIT', X(180) - 7, yb - 14, F(500, 11, MONOF), COL.paper, 'right'); }
        c.restore();
      }
      // one bar per statutory clock: outline to the legal limit, filled to where the firm is
      const by0 = ry + (wide ? 66 : 44);
      // the needle runs faint behind the bar labels, so they stay readable
      const xn = X(day), yn0 = ry - (wide ? 96 : 50), yn1 = by0 + 4 * rowH + 16;
      c.strokeStyle = rgba(COL.signal, 0.45); c.lineWidth = 1.5; c.beginPath(); c.moveTo(xn, ry + 16); c.lineTo(xn, yn1); c.stroke();
      LAW.forEach((L, k) => {
        const y = by0 + k * rowH, xs = X(L[2]), xe = X(L[3]), over = xe > x1 + 1, xe2 = Math.min(xe, x1);
        const nameF = F(500, wide ? 13 : 11, SANS), name = wide ? L[0] : L[1];
        txt(c, name, x0, y - 10, nameF, COL.paper, 'left');
        const nw = c.measureText(name).width;
        txt(c, 'law: ' + L[5], x0 + nw + 10, y - 10, F(400, wide ? 12 : 10, MONOF), COL.muted, 'left');
        rr(c, xs, y, Math.max(8, xe2 - xs), 8, 4); c.strokeStyle = rgba(COL.blue, 0.65); c.lineWidth = 1; c.stroke();
        if (day > L[2]) { rr(c, xs, y, Math.max(8, X(clamp(day, L[2], L[4])) - xs), 8, 4); c.fillStyle = day >= L[4] - 0.01 ? COL.blue : rgba(COL.blue, 0.6); c.fill(); }
        c.strokeStyle = COL.paper; c.lineWidth = 1.5; c.beginPath(); c.moveTo(X(L[4]), y - 3); c.lineTo(X(L[4]), y + 11); c.stroke();
        if (over) txt(c, 'to day ' + L[3] + ' →', x1, y - 10, F(400, wide ? 12 : 10, MONOF), rgba(COL.amber, 1 - zoom), 'right');
      });
      // needle
      c.strokeStyle = COL.signal; c.lineWidth = 1.5; c.beginPath(); c.moveTo(xn, yn0); c.lineTo(xn, ry + 16); c.stroke();
      c.beginPath(); c.moveTo(xn - 6, yn0 - 9); c.lineTo(xn + 6, yn0 - 9); c.lineTo(xn, yn0); c.closePath(); c.fillStyle = COL.signal; c.fill();
      if (wide) leader(c, xn, yn1, ax, ay);
    };
  });

  /* ---------- every year: the financial-year dial, 79 dates ---------- */
  addScene('year', s => {
    const MONTHS = ['April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'January', 'February', 'March'];
    // name, colour, ring (0 is the outermost)
    const REG = { gst: ['GST', '#5fd39a', 0], it: ['Income tax', '#6aa2e8', 1], mca: ['MCA', '#b49cf5', 2], lab: ['Labour', '#ecd06f', 3], rbi: ['RBI', '#f58bb8', 4] };
    const MONTHLY = [['it', 7], ['lab', 10], ['gst', 11], ['lab', 15], ['gst', 20]];
    const EXTRA = [
      [['mca', 4, 'MBP-1'], ['mca', 8, 'DIR-8'], ['mca', 30, 'MSME-1, first of two']],
      [['it', 31, 'TDS return for the quarter']],
      [['it', 15, 'Advance tax'], ['it', 18, 'Form 16'], ['mca', 30, 'DPT-3']],
      [['rbi', 15, 'FLA return, by 15 July'], ['it', 31, 'TDS return for the quarter']],
      [],
      [['it', 15, 'Advance tax'], ['mca', 30, 'DIR-3 KYC']],
      [['mca', 27, 'AOC-4, after the annual general meeting'], ['mca', 31, 'MSME-1, second of two'], ['it', 31, 'TDS return for the quarter']],
      [['mca', 29, 'MGT-7, after the annual general meeting']],
      [['it', 15, 'Advance tax'], ['gst', 31, 'GSTR-9, once a year']],
      [['it', 31, 'TDS return for the quarter']],
      [],
      [['it', 15, 'Advance tax']]
    ];
    const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
    const pips = s.capBox.querySelector('.pips'), every = s.capBox.querySelector('.every');
    MONTHS.forEach((name, m) => {
      pips.appendChild(mk('i', m ? '' : 'is-on'));
      const a = mk('article', m ? 'cap' : 'cap is-on'), kp = mk('p', 'kicker');
      kp.appendChild(mk('b', '', name.slice(0, 3).toUpperCase())); kp.appendChild(document.createTextNode(' · ' + (5 + EXTRA[m].length) + ' of 79 dates'));
      a.appendChild(kp); a.appendChild(mk('h3', '', name));
      if (EXTRA[m].length) {
        a.appendChild(mk('p', '', 'On top of the monthly five:'));
        const ul = mk('ul');
        EXTRA[m].forEach(x => { const li = mk('li'), dot = mk('i'); dot.style.background = REG[x[0]][1]; li.appendChild(dot); const d = mk('div', '', x[2] + ' '); d.appendChild(mk('span', '', REG[x[0]][0])); li.appendChild(d); ul.appendChild(li); });
        a.appendChild(ul);
      } else a.appendChild(mk('p', '', 'Only the monthly five. Nothing extra falls due.'));
      s.capBox.insertBefore(a, every);
    });
    // the month, day by day: one card per month, in the space between the dial and the caption
    const FIVE = ['TDS payment', 'Professional tax', 'GSTR-1', 'PF and ESI', 'GSTR-3B'];
    const NOW_M = 6, NOW_D = 20;                       // the page's "today", 20 October: the same day the hero's Comply sheet uses (46 of 79 filed)
    const led = mk('div', 'yl');
    s.stage.insertBefore(led, s.capBox);
    let run = 0, nextSeen = false;
    const leds = MONTHS.map((name, m) => {
      const rows = MONTHLY.map((x, j) => [x[0], x[1], FIVE[j], '']).concat(EXTRA[m].map(x => {
        // "AOC-4, after the annual general meeting" and "TDS return for the quarter": the filing's name, then its note
        const t = x[2], a = t.indexOf(','), b = t.indexOf(' for the ');
        return a > 0 ? [x[0], x[1], t.slice(0, a), t.slice(a + 2)] : b > 0 ? [x[0], x[1], t.slice(0, b), t.slice(b + 1)] : [x[0], x[1], t, ''];
      })).sort((p, q) => p[1] - q[1]);
      run += rows.length;
      const card = mk('article', m ? 'yl-m' : 'yl-m is-on'), head = mk('p', 'yl-h'), list = mk('ol', 'yl-l'), foot = mk('p', 'yl-f'), bar = mk('span', 'yl-bar'), fill = mk('i');
      card.setAttribute('aria-label', name + ', day by day');
      head.appendChild(mk('b', '', name)); head.appendChild(mk('span', '', 'day by day')); head.appendChild(mk('em', '', rows.length + ' dates'));
      rows.forEach(r => {
        const done = m < NOW_M || (m === NOW_M && r[1] <= NOW_D), next = !done && !nextSeen;
        if (next) nextSeen = true;
        const li = mk('li', 'yl-r' + (done ? ' is-done' : next ? ' is-next' : '')), dot = mk('i', 'yl-dot'), nm = mk('span', 'yl-n', r[2]);
        dot.style.background = REG[r[0]][1];
        nm.appendChild(mk('small', '', REG[r[0]][0] + (r[3] ? ' · ' + r[3] : '')));
        li.appendChild(mk('span', 'yl-d', (r[1] < 10 ? '0' : '') + r[1])); li.appendChild(dot); li.appendChild(nm);
        li.appendChild(mk('span', 'yl-s', done ? 'Filed' : next ? 'Due next' : 'Upcoming'));
        list.appendChild(li);
      });
      fill.style.width = (run / 79 * 100).toFixed(1) + '%'; bar.appendChild(fill);
      foot.appendChild(bar); foot.appendChild(mk('span', '', run + ' of 79'));
      foot.appendChild(mk('span', 'yl-long', m === 11 ? 'the whole year' : 'by the end of ' + name));
      card.appendChild(head); card.appendChild(list); card.appendChild(foot); led.appendChild(card);
      return card;
    });
    let ledKey = '', ledOn = 0;
    function setLed(x, w, i) {
      const key = i < 0 ? 'off' : Math.round(x) + '|' + Math.round(w);
      if (key !== ledKey) { ledKey = key; led.classList.toggle('is-in', i >= 0); if (i >= 0) { led.style.left = Math.round(x) + 'px'; led.style.width = Math.round(w) + 'px'; } }
      if (i >= 0 && i !== ledOn) { ledOn = i; leds.forEach((n, j) => n.classList.toggle('is-on', j === i)); }
    }
    const KEYS = MONTHS.map((_, i) => 0.04 + i * 0.92 / 11);
    return p => {
      const { c, w, h, wide, capL, capT, ax, ay } = layout(s);
      // a half dial with no drawn edge: the circle's centre sits on the left edge of the screen, so the screen
      // itself cuts it in half. This month sits at three o'clock, the months behind it are above, the ones ahead below.
      let R, cy;
      const cx = 0;
      if (wide) { R = Math.min(h * 0.5 - 26, capL - 150); cy = h * 0.5; }
      else { const free = capT - 20; R = Math.min((free - 20) * 0.5, w - 70); cy = 10 + free * 0.5; }
      if (!(R > 40)) return;   // nothing to draw into yet (the stage has no size during a layout change)
      const f = along(p, KEYS), cur = Math.round(f), rot = -f * 30 * RAD;
      setActive(s, cur);
      const ring = i => R * (0.75 - i * 0.092), k = clamp(R / 300, 0.75, 1.35);
      c.save(); c.translate(cx, cy);
      c.save();
      c.strokeStyle = rgba(COL.paper, 0.13); c.lineWidth = 1;
      for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(0, 0, ring(i), 0, TAU); c.stroke(); }
      c.beginPath(); c.arc(0, 0, R, 0, TAU); c.stroke();
      // the fixed window at three o'clock: this month
      c.beginPath(); c.arc(0, 0, R * 0.845, -15 * RAD, 15 * RAD); c.arc(0, 0, R * 0.3, 15 * RAD, -15 * RAD, true); c.closePath();
      c.fillStyle = rgba(COL.paper, 0.06); c.fill(); c.strokeStyle = rgba(COL.paper, 0.35); c.stroke();
      c.save(); c.rotate(rot);
      c.strokeStyle = rgba(COL.paper, 0.45); c.beginPath();
      for (let i = 0; i < 120; i++) { const a = i * 3 * RAD, major = (i * 3) % 30 === 15; c.moveTo(Math.cos(a) * R * 0.86, Math.sin(a) * R * 0.86); c.lineTo(Math.cos(a) * R * (major ? 0.905 : 0.875), Math.sin(a) * R * (major ? 0.905 : 0.875)); }
      c.stroke();
      const mf = F(500, Math.max(10, R * 0.03), MONOF);
      MONTHS.forEach((name, m) => {
        // (a label too close to the flat side would be cut in half, so it waits behind the line)
        if (Math.cos(m * 30 * RAD + rot) > 0.2) {
          c.save(); c.rotate(m * 30 * RAD);
          txt(c, name.slice(0, 3).toUpperCase(), R * 0.95, 0, mf, m === cur ? COL.paper : rgba(COL.muted, 0.8), 'center');
          c.restore();
        }
        MONTHLY.concat(EXTRA[m]).forEach((x, j) => {
          const a = (m * 30 - 15 + x[1] / 31.5 * 30) * RAD, wa = Math.atan2(Math.sin(a + rot), Math.cos(a + rot));
          const on = Math.abs(wa) <= 15 * RAD, r = ring(REG[x[0]][2]), px = Math.cos(a) * r, py = Math.sin(a) * r, extra = j >= 5;
          c.beginPath(); c.arc(px, py, (on ? 5 : 3.2) * k, 0, TAU);
          c.globalAlpha = on ? 1 : 0.55; c.fillStyle = REG[x[0]][1]; c.fill(); c.globalAlpha = 1;
          if (extra && on) { c.beginPath(); c.arc(px, py, 9 * k, 0, TAU); c.strokeStyle = COL.paper; c.lineWidth = 1; c.stroke(); }
        });
      });
      c.restore();
      // the hub, cut in half like the rest
      c.beginPath(); c.arc(0, 0, R * 0.3, 0, TAU); c.fillStyle = COL.navy2; c.fill(); c.strokeStyle = rgba(COL.paper, 0.3); c.lineWidth = 1; c.stroke();
      if (R * 0.3 >= 104) { txt(c, 'FY 2026-27', 14, -9, F(600, 15, DISP), COL.paper, 'left'); txt(c, '79 dates', 14, 12, F(400, 11, MONOF), COL.muted, 'left'); }
      else {
        c.save(); c.rotate(-90 * RAD);
        txt(c, 'FY 2026-27', 0, R * 0.1, F(600, Math.max(11, R * 0.062), DISP), COL.paper, 'center');
        txt(c, '79 dates', 0, R * 0.2, F(400, 10, MONOF), COL.muted, 'center');
        c.restore();
      }
      c.restore();
      // the pointer, from the right
      c.beginPath(); c.moveTo(R + 8, 0); c.lineTo(R + 26, -9); c.lineTo(R + 26, 9); c.closePath(); c.fillStyle = COL.signal; c.fill();
      c.restore();
      // the day-by-day card takes the space between the pointer and the caption, when there is room for it
      const gl = cx + R + 46, room = capL - 30 - gl;
      if (wide && room >= 232) {
        const lw = Math.min(room, 540), lx = gl + (room - lw) / 2;
        setLed(lx, lw, cur);
        c.strokeStyle = COL.signal; c.lineWidth = 1.5; c.beginPath(); c.moveTo(cx + R + 30, cy); c.lineTo(lx - 9, cy); c.stroke();
        c.beginPath(); c.arc(lx - 9, cy, 3.5, 0, TAU); c.fillStyle = COL.signal; c.fill();
      } else {
        setLed(0, 0, -1);
        if (wide) leader(c, cx + R + 30, cy, ax, ay);
      }
    };
  });

  /* ---------- one record, pulled apart into its four layers ---------- */
  addScene('record', s => {
    const KEYS = [0.2, 0.42, 0.64, 0.86], NAMES = ['', 'OWNER', 'DUE DATE', 'DOCUMENT', 'AUDIT ENTRY', ''];
    const K = 0.5, SH = 0.62; // tilt, and a sheet's depth as a share of its half-width
    return p => {
      const { c, w, h, wide, capL, capT, ax, ay } = layout(s);
      let R, cx, midY, room;
      if (wide) { const free = capL - 40; R = Math.min(h * 0.21, (free - 230) / 2.5); cx = free / 2 + 34; midY = h * 0.5; room = h * 0.88; }
      else { const free = capT - 22; R = Math.min(w * 0.3, free * 0.25); cx = (w - 44) / 2; midY = 10 + free / 2; room = free - 10; }
      const yaw = -0.62 + p * 0.2, sn = Math.abs(Math.sin(yaw)), cs = Math.cos(yaw);
      const vy = (sn * R + cs * SH * R) * K, hx = cs * R + sn * SH * R, th = Math.max(4, R * 0.04);
      const g = ease(seg(p, 0.02, 0.15)) * (1 - ease(seg(p, 0.9, 0.99)));
      const E = g * R * 0.5, pitch = th + g * Math.max(0, (room - 2 * vy - 6 * th - R * 0.5) / 5);
      const f = along(p, KEYS), cur = Math.round(f);
      setActive(s, cur);
      const act = L => (L < 1 || L > 4) ? 0 : ease(clamp(1 - Math.abs(f - (L - 1)) * 1.7));
      // layers above the one being read lift a little more, so its face shows
      const yOf = L => midY + (2.5 - L) * pitch + E * 0.5 - E * clamp(L - (f + 1));
      const u = R;
      function face(L, b) {
        const ink = a => rgba(COL.paper, a * lerp(0.4, 1, b)), dim = a => rgba(COL.muted, a * lerp(0.45, 1, b)), lit = b > 0.5;
        if (L === 0) {
          c.strokeStyle = ink(0.25); c.lineWidth = 1; c.beginPath();
          for (let j = -2; j <= 2; j++) { c.moveTo(-u * 0.8, j * u * 0.2); c.lineTo(u * 0.8, j * u * 0.2); } c.stroke();
        } else if (L === 1) {
          [['C', 'CLIENT'], ['F', 'FIRM'], ['M', 'MCA']].forEach((o, j) => {
            const x = (j - 1) * u * 0.56, on = j === 1 && lit;
            c.beginPath(); c.arc(x, -u * 0.1, u * 0.19, 0, TAU);
            if (on) { c.fillStyle = COL.blue; c.fill(); } c.strokeStyle = on ? COL.blue : ink(0.7); c.lineWidth = 1.5; c.stroke();
            txt(c, o[0], x, -u * 0.09, F(600, u * 0.2, DISP), on ? COL.navy : ink(0.9), 'center');
            txt(c, o[1], x, u * 0.3, F(500, Math.max(7, u * 0.075), MONOF), on ? COL.paper : dim(0.9), 'center');
          });
        } else if (L === 2) {
          txt(c, '20', -u * 0.5, -u * 0.06, F(700, u * 0.5, DISP), ink(1), 'center');
          txt(c, 'OCT', -u * 0.5, u * 0.32, F(500, Math.max(7, u * 0.1), MONOF), lit ? COL.amber : dim(0.9), 'center');
          const cs2 = u * 0.105, gp = u * 0.032;
          for (let r = 0; r < 4; r++) for (let q = 0; q < 7; q++) {
            const x = u * 0.02 + q * (cs2 + gp), y = -u * 0.28 + r * (cs2 + gp), due = r === 2 && q === 5;
            if (due && lit) { c.fillStyle = COL.signal; c.fillRect(x, y, cs2, cs2); }
            else { c.strokeStyle = ink(due ? 0.9 : 0.35); c.lineWidth = 1; c.strokeRect(x, y, cs2, cs2); }
          }
        } else if (L === 3) {
          c.strokeStyle = ink(0.8); c.lineWidth = 1.5; c.strokeRect(-u * 0.78, -u * 0.44, u * 0.56, u * 0.88);
          c.lineWidth = 1; c.beginPath(); for (let j = 0; j < 6; j++) { c.moveTo(-u * 0.7, -u * 0.32 + j * u * 0.125); c.lineTo(-u * (j === 5 ? 0.46 : 0.3), -u * 0.32 + j * u * 0.125); } c.stroke();
          txt(c, 'GSTR-3B', -u * 0.08, -u * 0.26, F(600, u * 0.15, DISP), ink(1), 'left');
          txt(c, 'ACKNOWLEDGEMENT', -u * 0.08, -u * 0.06, F(500, Math.max(7, u * 0.07), MONOF), dim(0.9), 'left');
          c.save(); c.translate(u * 0.36, u * 0.25); c.rotate(-0.14);
          rr(c, -u * 0.3, -u * 0.12, u * 0.6, u * 0.24, 5); c.strokeStyle = lit ? COL.green : ink(0.6); c.lineWidth = 2; c.stroke();
          txt(c, 'FILED', 0, u * 0.005, F(700, u * 0.15, DISP), lit ? COL.green : ink(0.6), 'center'); c.restore();
        } else if (L === 4) {
          [['Filed, 20 Oct', 'the firm'], ['Reviewed', 'the firm'], ['Uploaded', 'the client'], ['Step opened', 'the firm']].forEach((r, j) => {
            const y = -u * 0.38 + j * u * 0.25;
            c.beginPath(); c.arc(-u * 0.78, y, u * 0.028, 0, TAU); c.fillStyle = j === 0 && lit ? COL.signal : ink(0.7); c.fill();
            txt(c, r[0], -u * 0.68, y, F(500, u * 0.105, SANS), ink(1), 'left');
            txt(c, r[1], u * 0.8, y, F(400, Math.max(7, u * 0.075), MONOF), dim(0.9), 'right');
            if (j < 3) { c.strokeStyle = ink(0.18); c.lineWidth = 1; c.beginPath(); c.moveTo(-u * 0.82, y + u * 0.125); c.lineTo(u * 0.82, y + u * 0.125); c.stroke(); }
          });
        } else {
          txt(c, 'FILING', -u * 0.8, -u * 0.34, F(500, Math.max(7, u * 0.075), MONOF), lit ? COL.amber : dim(0.9), 'left');
          txt(c, 'GSTR-3B, Sept', -u * 0.8, -u * 0.08, F(600, u * 0.17, DISP), ink(1), 'left');
          rr(c, -u * 0.8, u * 0.14, u * 0.74, u * 0.24, 6); c.strokeStyle = lit ? COL.green : ink(0.6); c.lineWidth = 1.5; c.stroke();
          txt(c, 'Filed 20 Oct', -u * 0.43, u * 0.265, F(500, Math.max(7, u * 0.085), MONOF), lit ? COL.green : ink(0.7), 'center');
        }
      }
      for (let L = 0; L < 6; L++) {
        const a = act(L), x = cx + a * g * R * 0.22, y = yOf(L), b = lerp(1, lerp(0.12, 1, a), g);
        for (let o = Math.round(th); o >= 0; o--) {
          c.save(); c.translate(x, y + o); c.scale(1, K); c.rotate(yaw);
          rr(c, -u, -u * SH, u * 2, u * SH * 2, u * 0.07);
          c.fillStyle = o ? COL.navy : (a > 0.5 || g < 0.5 ? COL.navy3 : COL.navy2); c.fill();
          if (o === 0 || o === Math.round(th)) { c.strokeStyle = rgba(COL.blue, lerp(0.4, 1, b)); c.lineWidth = o ? 1 : 1.5; c.stroke(); }
          if (o === 0) face(L, b);
          c.restore();
        }
      }
      if (g > 0.01) {
        c.save(); c.globalAlpha = g;
        if (wide) for (let L = 1; L <= 4; L++) txt(c, '0' + L + '  ' + NAMES[L], cx - hx - 20, yOf(L), F(500, 11, MONOF), rgba(COL.paper, lerp(0.5, 1, act(L))), 'right');
        // the gauge beside the stack: the pointer climbs it
        const rx = cx + hx + R * 0.22 + 26, lo = Math.min(Math.floor(f), 2), yP = lerp(yOf(1 + lo), yOf(2 + lo), f - lo);
        c.setLineDash([2, 5]); c.strokeStyle = rgba(COL.paper, 0.45); c.lineWidth = 1;
        c.beginPath(); c.moveTo(rx, yOf(1)); c.lineTo(rx, yOf(4)); c.stroke(); c.setLineDash([]);
        c.beginPath(); for (let L = 1; L <= 4; L++) { c.moveTo(rx - 5, yOf(L)); c.lineTo(rx + 5, yOf(L)); } c.stroke();
        c.strokeStyle = COL.signal; c.lineWidth = 1.5; c.beginPath(); c.moveTo(rx, yOf(1)); c.lineTo(rx, yP); c.stroke();
        const rim = cx + hx * 0.86 + act(cur + 1) * g * R * 0.22;
        c.beginPath(); c.moveTo(rim, yP); c.lineTo(rx, yP); c.stroke();
        if (wide) leader(c, rx, yP, ax, ay);
        c.beginPath(); c.arc(rim, yP, 3.5, 0, TAU); c.fillStyle = COL.signal; c.fill();
        c.restore();
      }
    };
  });

  function frame() {
    const vh = window.innerHeight, navH = navEl.offsetHeight;
    for (const s of scenes) {
      const r = s.el.getBoundingClientRect();
      if (r.bottom < -40 || r.top > vh + 40) continue;
      const target = clamp((navH - r.top) / Math.max(1, r.height - s.stage.offsetHeight));
      s.p = reduce ? target : s.p + (target - s.p) * 0.14;
      if (Math.abs(target - s.p) < 0.0004) s.p = target;
      s.render(s.p);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();

;

window.MV = (() => {
  // write a style only when it changes
  const put = (el, k, v) => { const c = el._mv || (el._mv = {}); if (c[k] !== v) { c[k] = v; el.style[k] = v; } };
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const soft = t => t * t * (3 - 2 * t);
  const norm = a => ((a + 180) % 360 + 360) % 360 - 180;
  const pos = (i, b) => ((i - b) % 3 + 3) % 3;          // a sheet's place relative to the one on show: 0, 1 next, 2 the one before
  return { put, clamp01, ease, soft, norm, pos };
})();

window.MV_ART = (() => {
  // the sheet on show faces you; the next one waits on the right, the one before on the left. A change glides them one place
  // round, and the sheet that has to cross over goes the long way, behind the others.
  const P = [{ x: 0, z: 40, ry: 0, s: 0.8, d: 0 }, { x: 268, z: -190, ry: -60, s: 0.78, d: 0.45 }, { x: -268, z: -190, ry: 60, s: 0.78, d: 0.45 }];
  let cs = [], dims = [];
  function init(root, api) { cs = [...root.querySelectorAll('.hk-c')]; dims = cs.map(c => c.querySelector('.hk-dim')); cs.forEach((c, i) => c.addEventListener('click', () => api.pick(i))); }
  function render(s) {
    const p = s.turning ? MV.ease(MV.clamp01(s.t / 950)) : 0, base = s.turning ? s.from : s.idx;
    cs.forEach((el, i) => {
      const a = MV.pos(i, base), b = s.turning ? MV.pos(i, s.to) : a, A = P[a], B = P[b];
      const pz = s.turning && (a === 0 || b === 0) ? MV.ease(MV.clamp01(s.t / 620)) : p;
      let x = A.x + (B.x - A.x) * p, z = A.z + (B.z - A.z) * pz, ry = A.ry + (B.ry - A.ry) * p, k = A.s + (B.s - A.s) * p, d = A.d + (B.d - A.d) * p, o = 1;
      if (s.turning && ((s.dir > 0 && a === 2) || (s.dir < 0 && a === 1))) { const w = Math.sin(Math.PI * p); z -= 300 * w; d = Math.min(0.85, d + 0.35 * w); o = 1 - 0.5 * w; }
      MV.put(el, 'transform', 'translateX(' + x.toFixed(1) + 'px) translateZ(' + z.toFixed(1) + 'px) rotateY(' + ry.toFixed(2) + 'deg) scale(' + k.toFixed(3) + ')');
      MV.put(el, 'opacity', o.toFixed(3)); MV.put(dims[i], 'opacity', d.toFixed(3)); MV.put(el, 'cursor', b === 0 ? 'default' : 'pointer');
    });
  }
  return { D: 1000, init, render };
})();

/*====*/

/* The headline word types itself as on the live site; each time it changes, the object beside it moves to the matching stage.
   The names under the object pick a stage. The object itself is window.MV_ART: it draws any moment of a change from the state. */
(() => {
  const box = document.getElementById('mv'), swap = document.getElementById('swap'), A = window.MV_ART, MV = window.MV;
  if (!box || !swap || !A || !MV) return;
  const hero = box.closest('.hero') || box, view = box.querySelector('.mv-view');
  const tabs = [...box.querySelectorAll('.mv-tabs button')], bars = tabs.map(b => b.querySelector('i'));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const WORDS = ['incorporation', 'registrations', 'compliance'];
  const TYPE = 75, DEL = 45, GAP = 300, HOLD = 2600, HOLD_PICKED = 6000, ARRIVE = reduce ? 0 : 900;
  const START = Math.max(0, Math.min(2, +box.dataset.start || 0));
  let idx = START, turning = false, tt = 0, dur = 1, from = idx, to = idx, dir = 1, turnId = 0;
  let hold = -ARRIVE, holdFor = HOLD, queued = null, paused = false, frozen = false, lastText = null, lastOn = -1;
  const artDur = d => typeof A.dur === 'function' ? A.dur(d) : A.D;

  function layout() { const W = view.clientWidth; if (W) box.style.setProperty('--k', Math.min(1.12, W / 730).toFixed(4)); }
  function setText(s) { if (s !== lastText) { lastText = s; swap.textContent = s; } }
  function setOn(i) { if (i !== lastOn) { lastOn = i; tabs.forEach((b, j) => b.setAttribute('aria-pressed', String(j === i))); } }
  function go(next, thenHold, picked) {
    const steps = ((next - idx) % 3 + 3) % 3;
    if (!steps) return;
    // by itself the object always moves on to the next stage; a picked stage one back is reached by moving back
    dir = picked && steps === 2 ? -1 : 1;
    from = idx; to = next; holdFor = thenHold; turnId++;
    if (reduce) { idx = to; hold = 0; setText(WORDS[idx]); setOn(idx); return; }
    dur = Math.max(artDur(dir), WORDS[from].length * DEL + GAP + WORDS[to].length * TYPE);
    turning = true; tt = 0;
  }
  function step(dt) {
    if (!turning) {
      if (queued !== null) { const q = queued; queued = null; if (q !== idx) go(q, HOLD_PICKED, true); return; }
      if (paused || reduce) return;
      hold += dt;
      if (hold >= holdFor) go((idx + 1) % 3, HOLD, false);
      return;
    }
    tt += dt;
    const delEnd = WORDS[from].length * DEL, typeAt = delEnd + GAP;
    if (tt < delEnd) setText(WORDS[from].slice(0, Math.max(0, WORDS[from].length - Math.ceil(tt / DEL))));
    else if (tt < typeAt) setText('');
    else setText(WORDS[to].slice(0, Math.min(WORDS[to].length, 1 + Math.floor((tt - typeAt) / TYPE))));
    setOn(tt / dur < 0.5 ? from : to);
    if (tt >= dur) { turning = false; idx = to; hold = 0; tt = 0; setText(WORDS[idx]); setOn(idx); }
  }
  const S = {};
  function render() {
    S.idx = idx; S.from = from; S.to = to; S.dir = dir; S.turning = turning; S.t = tt; S.turnId = turnId; S.reduce = reduce;
    A.render(S);
    // the line over the name on show fills while it waits: when it is full, the object moves on
    const auto = !reduce && !paused;
    bars.forEach((b, i) => {
      let f = 0;
      if (!turning && i === idx) f = auto ? MV.clamp01(hold / holdFor) : 1;
      MV.put(b, 'transform', 'scaleX(' + f.toFixed(3) + ')');
    });
  }
  function pick(i) { if (reduce) { go(i, HOLD, true); render(); } else queued = i; }
  tabs.forEach((b, i) => b.addEventListener('click', () => pick(i)));

  let last = 0;
  function frame() {
    const now = performance.now(), dt = last ? Math.max(0, Math.min(100, now - last)) : 0;
    last = now;
    const r = hero.getBoundingClientRect();
    if (!frozen && r.bottom > 60 && r.top < innerHeight) { step(dt); render(); }
    requestAnimationFrame(frame);
  }
  // for a page or a test that wants to drive it
  window.VCFOHero = {
    pause(v) { paused = !!v; },
    replay() { turning = false; queued = null; idx = from = to = START; turnId++; tt = 0; hold = -ARRIVE; holdFor = HOLD; setText(WORDS[idx]); setOn(idx); render();
               box.classList.remove('mv-in'); void box.offsetWidth; box.classList.add('mv-in'); },
    pick,
    state() { return { idx, turning, t: Math.round(tt), dur: Math.round(dur), hold: Math.round(hold), paused }; },
    tick(ms) { for (let e = 0; e < ms; e += 16) step(Math.min(16, ms - e)); render(); }
  };
  A.init(box.querySelector('.mv-art'), { pick });
  if (window.ResizeObserver) new ResizeObserver(layout).observe(view); else addEventListener('resize', layout);
  layout();
  setText(WORDS[idx]); setOn(idx);
  // ?still=from,to,ms holds one moment of a change, for pictures of the page
  const still = /[?&]still=(\d),(\d),(\d+)/.exec(location.search);
  if (still) {
    frozen = true; box.classList.remove('mv-in'); idx = from = to = +still[1]; hold = 0; setText(WORDS[idx]); setOn(idx);
    if (+still[2] !== idx) { go(+still[2], HOLD, true); window.VCFOHero.tick(+still[3]); }
  }
  render();
  requestAnimationFrame(frame);
})();

;

/* the journey line draws itself the first time it comes into view */
(function () {
  const jr = document.querySelector('.jr');
  if (!jr) return;
  if (!('IntersectionObserver' in window)) { jr.classList.add('is-in'); return; }
  const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { jr.classList.add('is-in'); io.disconnect(); } }, { threshold: 0.35 });
  io.observe(jr);
})();

;

/* the portal screens: a tab, or a click on the screen behind, brings that screen forward */
(function () {
  const stage = document.querySelector('.pv-stage');
  if (!stage) return;
  const shots = [...stage.querySelectorAll('.pv-shot')], tabs = [...document.querySelectorAll('.pv-tabs button')];
  function front(i) {
    shots.forEach((n, j) => n.classList.toggle('is-front', j === i));
    tabs.forEach((b, j) => b.setAttribute('aria-pressed', j === i ? 'true' : 'false'));
  }
  tabs.forEach((b, i) => b.addEventListener('click', () => front(i)));
  shots.forEach((n, i) => n.addEventListener('click', () => front(i)));
})();

;

/* Stage 3: the certificate unfolds. Scroll pulls the folded strip open, one card for each milestone day. */
(() => {
  const scene = document.querySelector('[data-scene="fold"]');
  if (!scene) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { scene.classList.add('cf-static'); return; }
  const G = {"w":240,"h":344,"days":[0,7,15,30,45],"start":"<b>One sheet arrives.</b> Five more are folded inside it.","end":"<b>All eleven steps closed by day 45.</b> The longest legal limit still has 135 days left on it.","words":["No","One","Two","Three","Four","Five"]}, W = G.w, H = G.h, DAYS = G.days;
  // card k (0 to 4) opens between A[k] and B[k] of the scene. At T[k], just after it lies flat, it is closed out:
  // its pill turns from Next to Done and its caption comes up, both at that one scroll point.
  // Day 0 is the day the certificate is issued, so its card reads Issued and its caption is up from the start.
  const A = [0.02, 0.17, 0.35, 0.53, 0.71], B = [0.11, 0.29, 0.47, 0.65, 0.83], T = B.map(b => b + 0.01);
  const SHUT = 86, LOOSE = 71, FLAT = 6, COVER = 5, EYE = 2200, RAD = Math.PI / 180;
  const GUIDE = 420;          // the page guide sits at the right end of the captions (perched on them, or docked under them); robot and speech bubble reach this far left of that end
  const $ = s => scene.querySelector(s), $$ = s => [...scene.querySelectorAll(s)];
  const stage = $('.stage'), capBox = $('.caps'), view = $('.cf-view'), fold = $('.cf-fold'), nav = document.querySelector('.nav');
  const hud = $('.cf-hud'), dn = $('.cf-dn'), rail = $('.cf-rail'), fill = $('.cf-rf'), now = $('.cf-now'), ticks = $$('.cf-tk');
  const cover = $('.cf-p0'), panels = $$('.cf-p[data-k]'), caps = $$('.cap'), pips = $$('.pips i'), count = $('.cf-count');
  const meters = panels.map(el => [...el.querySelectorAll('.cf-m > i > b')].map(b => {
    const v = b.closest('.cf-m').querySelector('.cf-mv');
    return { b, v, used: +v.dataset.u };
  }));
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t * t * (3 - 2 * t), seg = (p, a, b) => clamp((p - a) / (b - a));

  // write a style or a class only when it changes
  const memo = new Map();
  const put = (el, key, val, fn) => { let m = memo.get(el); if (!m) memo.set(el, m = {}); if (m[key] !== val) { m[key] = val; fn(val); } };
  const css = (el, prop, val) => put(el, prop, val, v => { el.style[prop] = v; });
  const cls = (el, name, on) => put(el, '.' + name, on, v => el.classList.toggle(name, v));
  const pose = (el, x, z, yaw) => {
    css(el, 'transform', 'translate3d(' + x.toFixed(2) + 'px,0,' + z.toFixed(2) + 'px) rotateY(' + yaw.toFixed(2) + 'deg)');
    put(el, '--sh', clamp(Math.abs(yaw) / 46).toFixed(3), v => el.style.setProperty('--sh', v));
  };
  let shown = -1;
  function setActive(i) {
    if (i === shown) return;
    shown = i;
    caps.forEach((n, j) => n.classList.toggle('is-on', j === i));
    pips.forEach((n, j) => { n.classList.toggle('is-on', j === i); n.classList.toggle('is-done', j < i); });
  }

  // the free part of the stage: left of the captions (and of the guide perched on them) on a wide screen, above them on a phone
  const L = { x0: 0, x1: 0, cx: 0, cy: 0, s: 1, tilt: -9 };
  let lay = '';
  function layout() {
    const sr = stage.getBoundingClientRect(), cr = capBox.getBoundingClientRect(), hr = hud.getBoundingClientRect(), rr = rail.getBoundingClientRect();
    const w = sr.width, h = sr.height, wide = w >= 820, capL = cr.left - sr.left, capT = cr.top - sr.top;
    const key = [w, h, Math.round(capL), Math.round(capT), Math.round(hr.bottom - sr.top)].join('|');
    if (key === lay) return;
    lay = key;
    L.tilt = wide ? -9 : -5;
    L.x0 = wide ? Math.max(20, hr.left - sr.left) : 16;
    L.x1 = wide ? Math.min(capL - 48, cr.right - sr.left - GUIDE) : w - 16;
    const y0 = hr.bottom - sr.top + (wide ? 20 : 12), y1 = wide ? rr.top - sr.top - 56 : capT - 46;      // a fold that swings toward the reader looks taller: leave room for it
    const free = L.x1 - L.x0;
    L.s = clamp(Math.min((y1 - y0) / H, free / ((wide ? 2 : 1.42) * W)), 0.5, wide ? 1.35 : 1.05);
    L.cx = L.x0 + free / 2;
    L.cy = y0 + (y1 - y0) / 2;
    view.style.perspectiveOrigin = L.cx.toFixed(1) + 'px ' + (L.cy - 0.12 * H * L.s).toFixed(1) + 'px';
  }

  function render(p) {
    const o = A.map((a, k) => ease(seg(p, a, B[k])));
    let cap = 0, flat = 0;
    for (let k = 0; k < 5; k++) if (p >= T[k]) { flat = k + 1; cap = k; }
    // the strip: every card hangs on the free edge of the one before it, and the folds alternate
    let x = W * Math.cos(COVER * RAD), z = -W * Math.sin(COVER * RAD);
    pose(cover, 0, 0, COVER);
    const pts = [[x, z]];
    panels.forEach((el, k) => {
      const pre = ease(seg(p, k ? A[k] - 0.1 : 0, A[k]));           // the pull loosens the next fold before it opens
      const yaw = (k % 2 ? 1 : -1) * lerp(lerp(SHUT, LOOSE, pre), FLAT, o[k]);
      pose(el, x, z, yaw);
      x += W * Math.cos(yaw * RAD); z -= W * Math.sin(yaw * RAD);
      pts.push([x, z]);
      const done = k === 0 || p >= T[k];
      cls(el, 'is-done', done);
      cls(el, 'is-new', k === cap && flat > 0);
      cls(ticks[k], 'is-done', done);
      meters[k].forEach(m => {                                      // the meter fills to the day the firm closed the work
        css(m.b, 'transform', 'scaleX(' + o[k].toFixed(3) + ')');
        put(m.v, 'text', Math.round(m.used * o[k]), v => { m.v.textContent = v; });
      });
    });
    // slide: centred while the strip fits the free space; after that its newest edge stays just clear of the captions
    const s = L.s, free = L.x1 - L.x0;
    let tx = L.x0 + (free - x * s) / 2;
    pts.forEach(q => { tx = Math.min(tx, (L.x1 - L.cx) * (EYE - q[1] * s) / EYE + L.cx - q[0] * s); });
    css(fold, 'transform', 'translate3d(' + tx.toFixed(1) + 'px,' + (L.cy - H / 2).toFixed(1) + 'px,0) scale3d(' + s.toFixed(4) + ',' + s.toFixed(4) + ',' + s.toFixed(4) + ') rotateX(' + L.tilt + 'deg)');

    // the day, the rail, the captions and the running line
    let day = 0;
    for (let k = 1; k < 5; k++) day += (DAYS[k] - DAYS[k - 1]) * o[k];
    day = Math.round(day);
    put(dn, 'text', day, v => { dn.textContent = v; });
    css(fill, 'width', (day / 45 * 100).toFixed(2) + '%');
    css(now, 'left', (day / 45 * 100).toFixed(2) + '%');
    setActive(cap);
    const text = flat === 0 ? G.start : (flat === 5 && p >= T[4] + 0.04) ? G.end
      : '<b>Day ' + day + '.</b> ' + G.words[flat] + ' of five cards closed out.';
    put(count, 'html', text, v => { count.innerHTML = v; });
  }

  let p = 0, first = true;
  function target() {
    const r = scene.getBoundingClientRect(), navH = nav ? nav.offsetHeight : 60;
    return clamp((navH - r.top) / Math.max(1, r.height - stage.offsetHeight));
  }
  function frame() {
    const r = scene.getBoundingClientRect();
    if (first || (r.bottom > -40 && r.top < innerHeight + 40)) {
      const t = target();
      p = first ? t : p + (t - p) * 0.14;
      if (Math.abs(t - p) < 0.0004) p = t;
      layout(); render(p);
      if (first) requestAnimationFrame(() => scene.classList.add('cf-live'));   // pills change with a transition only after the first state is drawn
      first = false;
    }
    requestAnimationFrame(frame);
  }
  frame();
})();

;

/* stage 4: the hub follows the company's answers */
(function () {
  const root = document.getElementById('rg');
  if (!root) return;
  const togs = [...root.querySelectorAll('.rg-tog')], pres = [...root.querySelectorAll('.rg-pre')], cards = [...root.querySelectorAll('.rg-card')];
  const web = root.querySelector('.rg-web'), hub = root.querySelector('.rg-hub'), svg = root.querySelector('.rg-wires');
  const wires = [...root.querySelectorAll('.rg-wire')], pulses = [...root.querySelectorAll('.rg-pulse')];
  const n = document.getElementById('rg-n');
  const prof = new Set(togs.filter(t => t.getAttribute('aria-pressed') === 'true').map(t => t.dataset.f));
  const key = a => a.filter(Boolean).sort().join(',');
  function draw(flash) {
    togs.forEach(t => { const on = prof.has(t.dataset.f); t.setAttribute('aria-pressed', on ? 'true' : 'false'); t.querySelector('em').textContent = on ? 'Yes' : 'No'; });
    const now = key([...prof]);
    pres.forEach(p => p.setAttribute('aria-pressed', key(p.dataset.set.split(',')) === now ? 'true' : 'false'));
    let total = 0;
    cards.forEach((c, i) => {
      let k = 0, changed = false;
      c.querySelectorAll('.rg-it').forEach(it => {
        const f = it.dataset.f, on = !f || prof.has(f);
        if (on) k++;
        if (!f) return;
        const was = it.classList.contains('is-on');
        it.classList.toggle('is-on', on);
        it.querySelector('.rg-sr').textContent = on ? ', applies: ' : ', not needed: ';
        it.querySelector('.rg-wt').textContent = on ? it.dataset.y : it.dataset.n;
        it.title = (on ? 'Applies: ' + it.dataset.y : 'Not needed: ' + it.dataset.n);
        if (was !== on) { changed = true; if (flash) { it.classList.remove('is-flip'); void it.offsetWidth; it.classList.add('is-flip'); } }
      });
      c.querySelector('.rg-cn').textContent = k;
      c.classList.toggle('is-none', !k);
      if (wires[i]) wires[i].classList.toggle('is-none', !k);
      // a pulse runs from the hub down the wire to a card whose answers have just changed
      if (flash && changed && pulses[i]) { pulses[i].classList.remove('is-go'); void pulses[i].getBoundingClientRect(); pulses[i].classList.add('is-go'); }
      total += k;
    });
    n.textContent = total;
  }
  // the wires run from the middle of the hub to the middle of each card; the cards cover their ends
  function wire() {
    const b = web.getBoundingClientRect();
    if (!b.width || getComputedStyle(svg).display === 'none') return;
    svg.setAttribute('viewBox', '0 0 ' + b.width.toFixed(1) + ' ' + b.height.toFixed(1));
    const hr = hub.getBoundingClientRect(), hx = hr.left + hr.width / 2 - b.left, hy = hr.top + hr.height / 2 - b.top;
    cards.forEach((c, i) => {
      const r = c.getBoundingClientRect(), cx = r.left + r.width / 2 - b.left, cy = r.top + r.height / 2 - b.top, dx = cx - hx;
      const d = Math.abs(dx) < 40 ? 'M ' + hx.toFixed(1) + ' ' + hy.toFixed(1) + ' L ' + cx.toFixed(1) + ' ' + cy.toFixed(1)
        : 'M ' + hx.toFixed(1) + ' ' + hy.toFixed(1) + ' C ' + (hx + dx * 0.3).toFixed(1) + ' ' + hy.toFixed(1) + ' ' + (hx + dx * 0.5).toFixed(1) + ' ' + cy.toFixed(1) + ' ' + cx.toFixed(1) + ' ' + cy.toFixed(1);
      if (wires[i]) wires[i].setAttribute('d', d);
      if (pulses[i]) pulses[i].setAttribute('d', d);
    });
  }
  togs.forEach(t => t.addEventListener('click', () => {
    const f = t.dataset.f;
    if (prof.has(f)) { prof.delete(f); if (f === 'e10') prof.delete('e20'); }
    else { prof.add(f); if (f === 'e20') prof.add('e10'); }
    draw(true); wire();
  }));
  pres.forEach(p => p.addEventListener('click', () => { prof.clear(); p.dataset.set.split(',').filter(Boolean).forEach(f => prof.add(f)); draw(true); wire(); }));
  wire();
  if (window.ResizeObserver) new ResizeObserver(wire).observe(web); else addEventListener('resize', wire);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(wire);
  if (window.IntersectionObserver) new IntersectionObserver((es, io) => es.forEach(en => { if (en.isIntersecting) { web.classList.add('is-in'); io.disconnect(); } }), { threshold: 0.25 }).observe(web);
  else web.classList.add('is-in');
})();

;

/* one record: the glass follows the pointer, goes where a button sends it, and walks the rows by itself until touched */
(function () {
  const view = document.querySelector('.lk-view');
  if (!view) return;
  const img = view.querySelector('img'), card = document.querySelector('.lk-card'), chips = [...document.querySelectorAll('.lk-chip')];
  const SPOTS = [{"x": 440, "xs": 380, "y": 742, "box": [86, 692, 1160, 796], "step": "Step 2 of 25", "st": "Done", "stc": "done", "title": "Draft Board Resolution", "owner": "SBC", "owner2": "Drafted by the firm", "due": "1 Nov", "due2": "Done on 1 Nov", "doc": "Draft resolution", "doc2": "On record", "audit": ["1 Nov · SBC · draft prepared", "1 Nov · SBC · marked done"]}, {"x": 440, "xs": 380, "y": 857, "box": [86, 797, 1160, 914], "step": "Step 3 of 25", "st": "Waiting", "stc": "wait", "title": "Signed Board Resolution", "owner": "Your Company", "owner2": "Firm lead: Lead B", "due": "8 Jan", "due2": "Waiting on the client", "doc": "Signed resolution", "doc2": "Not uploaded yet", "audit": ["1 Nov · SBC · draft approved", "1 Nov · SBC · sent to sign"]}, {"x": 430, "xs": 380, "y": 972, "box": [86, 915, 1160, 1024], "step": "Step 4 of 25", "st": "Not started", "stc": "todo", "title": "Name Application", "owner": "SBC", "owner2": "Files once step 3 is in", "due": "After step 3", "due2": "Dated when step 3 closes", "doc": "Name application", "doc2": "Not started", "audit": ["No entries yet"]}, {"x": 430, "xs": 380, "y": 1087, "box": [86, 1025, 1160, 1140], "step": "Step 5 of 25", "st": "Not started", "stc": "todo", "title": "Name Approval", "owner": "MCA", "owner2": "The registry approves the name", "due": "After step 4", "due2": "Dated when step 4 closes", "doc": "Approval letter", "doc2": "Not started", "audit": ["No entries yet"]}, {"x": 1840, "xs": 1930, "y": 510, "box": [1222, 452, 2336, 560], "step": "Up next", "st": "Requested", "stc": "wait", "title": "NOC from the property owner", "owner": "Your Company", "owner2": "Asked for by the firm", "due": "16 Nov", "due2": "Requested from the client", "doc": "NOC, property owner", "doc2": "Not uploaded yet", "audit": ["Request sent to the client"]}];
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let cur = 1, timer = 0, touched = false;
  const put = (k, v) => { const el = card.querySelector('[data-k="' + k + '"]'); if (el) el.textContent = v; };
  function fill(i) {
    const s = SPOTS[i];
    ['step', 'st', 'title', 'owner', 'owner2', 'due', 'due2', 'doc', 'doc2'].forEach(k => put(k, s[k]));
    put('audit', s.audit.join('\n'));
    card.dataset.st = s.stc;
    chips.forEach((c, k) => c.setAttribute('aria-pressed', k === i ? 'true' : 'false'));
    card.classList.remove('is-swap'); void card.offsetWidth; card.classList.add('is-swap');
  }
  const small = window.matchMedia('(max-width: 899px)');
  function rest(i) { view.classList.remove('is-live'); view.style.setProperty('--lkx', small.matches ? SPOTS[i].xs : SPOTS[i].x); view.style.setProperty('--lky', SPOTS[i].y); }
  function go(i, move) { if (i !== cur) { cur = i; fill(i); } if (move) rest(i); }
  function stop() { touched = true; clearInterval(timer); timer = 0; }
  const at = ev => { const r = img.getBoundingClientRect(), k = 2400 / r.width; return [(ev.clientX - r.left) * k, (ev.clientY - r.top) * k]; };
  const hit = p => SPOTS.findIndex(s => p[0] >= s.box[0] && p[0] <= s.box[2] && p[1] >= s.box[1] && p[1] <= s.box[3]);

  chips.forEach((c, i) => c.addEventListener('click', () => { stop(); go(i, true); }));
  view.addEventListener('pointermove', ev => {
    if (ev.pointerType === 'touch') return;
    stop();
    const p = at(ev);
    view.classList.add('is-live');
    view.style.setProperty('--lkx', Math.max(140, Math.min(2260, p[0])).toFixed(0));
    view.style.setProperty('--lky', Math.max(110, Math.min(1270, p[1])).toFixed(0));
    const i = hit(p);
    if (i >= 0) go(i, false);
  });
  view.addEventListener('pointerleave', ev => { if (ev.pointerType !== 'touch') rest(cur); });
  view.addEventListener('click', ev => { const i = hit(at(ev)); if (i >= 0) { stop(); go(i, true); } });

  if (reduce || !('IntersectionObserver' in window)) return;
  const order = [0, 1, 2, 3, 4, 1];
  let n = 1;
  const io = new IntersectionObserver(es => es.forEach(x => {
    clearInterval(timer); timer = 0;
    if (x.isIntersecting && !touched) timer = setInterval(() => { n = (n + 1) % order.length; go(order[n], true); }, 3200);
  }), { threshold: 0.45 });
  io.observe(view);
})();

;

/* built by a firm that files: the folder opens when the section is reached; the four cards lean toward the pointer */
(function () {
  const sec = document.querySelector('#trust.tr');
  if (!sec) return;
  if (!('IntersectionObserver' in window)) sec.classList.add('in');
  else {
    const io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { sec.classList.add('in'); io.disconnect(); } }), { threshold: 0.18 });
    io.observe(sec);
  }
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  sec.querySelectorAll('.tr-card').forEach(c => {
    c.addEventListener('pointermove', ev => {
      const r = c.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width - 0.5, y = (ev.clientY - r.top) / r.height - 0.5;
      c.style.setProperty('--ry', (x * 9).toFixed(2) + 'deg');
      c.style.setProperty('--rx', (-y * 9).toFixed(2) + 'deg');
    });
    c.addEventListener('pointerleave', () => { c.style.setProperty('--rx', '0deg'); c.style.setProperty('--ry', '0deg'); });
  });
})();

;

/* the robot guide: picks the stop for what is on screen, flies to that stop's place, points at the thing and says its line */
(function () {
  const gd = document.querySelector('.gd');
  if (!gd) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = window.innerWidth < 700;
  const nav = document.querySelector('.nav');
  const say = gd.querySelector('.gd-say'), txt = gd.querySelector('.gd-txt'), num = gd.querySelector('.gd-n'), bar = gd.querySelector('.gd-bar i'), bot = gd.querySelector('.gd-bot');
  const nextB = gd.querySelector('.gd-next'), backB = gd.querySelector('.gd-back'), playB = gd.querySelector('.gd-play'), xB = gd.querySelector('.gd-x');
  const pill = document.querySelector('.gd-pill'), fly = document.querySelector('.gd-fly'), mark = document.querySelector('.gd-mark');
  const ttl = gd.querySelector('.gd-ttl'), tour = document.querySelector('.gd-tour'), veil = document.querySelector('.gd-veil');
  const tPlay = tour.querySelector('.gt-play'), tBack = tour.querySelector('.gt-back'), tNext = tour.querySelector('.gt-next'), tEnd = tour.querySelector('.gt-end');
  const tNum = tour.querySelector('.gt-num'), tName = tour.querySelector('.gt-name'), segs = tour.querySelector('.gt-segs');
  // on a phone there is one line per section, so the robot is not in the way of the captions for long
  const STOPS = [{"sel": "#top", "dock": "br", "perch": "#top .kicker", "align": "l", "lift": 6, "brief": true, "focus": "#mv", "name": "Welcome", "flat": true, "tour": "Here we go. I will stop at each part, show what it does, then move on. The bar at the top pauses, skips or ends the tour.", "text": "Hi, I'm the VCFO guide. This page shows how a company in India gets set up and stays compliant, in one portal. Scroll at your own pace, or press Play and I will walk you through it."}, {"sel": "#journey", "dock": "br", "focus": "#journey .jr", "name": "The map", "text": "Start with the map. Four stages happen once, then the filing calendar repeats every year. Each stop on this line jumps to its part of the page."}, {"sel": "#incorporate", "dock": "br", "to": 0.5, "perch": "#incorporate .caps", "host": "#incorporate .stage", "lift": 12, "name": "Stages 1 and 2", "text": "Stages 1 and 2: from the first papers to the certificate. As the page scrolls, one set of papers moves from the client, to the firm, to MCA."}, {"sel": "#incorporate", "dock": "br", "perch": "#incorporate .caps", "host": "#incorporate .stage", "lift": 12, "name": "Who holds it", "from": 0.5, "text": "Look at the column each step sits in. That is who holds it right now, so nobody has to ask where things stand."}, {"sel": "#after", "dock": "br", "to": 0.55, "perch": "#after .caps", "host": "#after .stage", "lift": 12, "name": "Stage 3", "text": "Stage 3. The certificate is the cover of a folded strip. As the page scrolls it opens, one card for each milestone day."}, {"sel": "#after", "dock": "br", "perch": "#after .caps", "host": "#after .stage", "lift": 12, "name": "Ahead of the law", "from": 0.55, "text": "Each card lists that day's work. Its bar shows the days used against the law's limit, and the pill turns to Done as it flattens."}, {"sel": "#register", "dock": "br", "to": 0.5, "focus": ".rg-side", "name": "Stage 4", "demo": "rg1", "text": "Stage 4: registrations. These eight questions describe a company. Answer yes or no, or pick one of the three examples."}, {"sel": "#register", "dock": "br", "focus": ".rg-list", "name": "Only what applies", "demo": "rg2", "from": 0.5, "text": "The map follows the answers. A ticked chip is a registration this company needs, a struck-out one it does not. The middle adds them up."}, {"sel": "#comply", "dock": "br", "to": 0.5, "perch": "#comply .caps", "host": "#comply .stage", "lift": 12, "name": "Every year", "text": "After set-up comes the yearly calendar. The half dial turns month by month. Each dot is a filing date, and its ring is the regulator."}, {"sel": "#comply", "dock": "br", "perch": "#comply .caps", "host": "#comply .stage", "lift": 12, "name": "This month", "from": 0.5, "text": "The lit wedge is the month in view, and the card beside it lists each of its dates, filed or still to come. A ringed dot is an extra filing."}, {"sel": "#portal", "dock": "br", "perch": "#portal", "focus": ".pv-stage", "pin": true, "name": "Inside the portal", "demo": "pv", "text": "These are real screens from the portal: the month the client opens, and the filings list behind it. The buttons on the left switch between them."}, {"sel": "#record", "dock": "br", "perch": ".lk-card", "align": "l", "focus": ".lk-body", "name": "One record", "demo": "lk", "roost": true, "text": "This is the real incorporation page from the portal. Put the glass on any row and the card shows that step's owner, due date, document and audit entry."}, {"sel": "#compare", "dock": "br", "focus": ".cp-card", "name": "The comparison", "text": "Six jobs, three ways of doing them. The blue column is VCFO Suite, with a tick on every line. A generic task tool manages three of them by hand. Spreadsheets and email manage none."}, {"sel": "#ask", "dock": "br", "focus": ".ak-panel", "name": "Ask VCFO", "text": "This picture is the real Ask VCFO panel from the portal, and that is me in it. I answer from the client's own project, and hand over to the firm's team when I cannot."}, {"sel": "#trust", "dock": "br", "to": 0.5, "focus": ".tr-hinge", "name": "Who built it", "text": "Who is behind it. SBC built this system for its own practice, and your firm gets the very same one: two leaves of one folder."}, {"sel": "#trust", "dock": "br", "focus": ".tr-four", "name": "Your data", "from": 0.5, "text": "Four promises about your data: hosted in India, logins kept sealed, an audit trail you can read, and email as the record."}, {"sel": "#faq", "dock": "bl", "focus": "#faq .faq", "name": "Questions", "demo": "faq", "text": "Six questions clients ask before the first step. Open any line to read its answer."}, {"sel": "#demo", "dock": "br", "focus": "#demo .cta-row", "name": "Book a demo", "flat": true, "text": "That is the whole tour. Book a demo to see all of this with your own company's steps and dates."}].map(s => ({ el: document.querySelector(s.sel), anchor: s.perch ? document.querySelector(s.perch) : null, host: s.host ? document.querySelector(s.host) : null, focus: s.focus ? document.querySelector(s.focus) : null, pin: !!s.pin, key: 'p:' + s.perch, align: s.align || 'r', lift: s.lift || 0, brief: !!(s.brief || s.host), from: s.from || 0, to: small ? 1 : (s.to || 1), dock: s.dock, name: s.name || 'Guide', demo: s.demo || '', flat: !!s.flat, roost: !!s.roost, tour: s.tour || '', text: s.text }))
    .filter(s => s.el && !(small && s.from > 0));
  if (!STOPS.length) return;
  STOPS.forEach(s => { s.scene = s.host ? s.host.closest('.scene') : null; segs.appendChild(document.createElement('i')); });
  const KEY = 'vcfo-guide-off', remember = v => { try { v ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch (e) {} };
  let cur = -1, spot = '', busy = false, off = (() => { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } })(), open = false, hideT = 0, raf = 0;
  let playing = false, gliding = false, tourT = 0, waved = false, markTop = -1e9;
  // the tour: touring = its bar is up; forced = the stop it is holding (whatever the scroll position says); armed = the stop being timed
  let touring = false, forced = -1, cruising = false, armed = -1, grace = 0, autoY = 0, dwellT = 0, demoT = [], hover = false, due = false, moveId = 0;
  const home = gd.parentNode;
  const navH = () => nav ? nav.offsetHeight : 60;
  const head = () => bot.offsetWidth * 200 / 340;
  // the line comes in word by word; the whole sentence is in the page from the start, so nothing jumps and a screen reader gets it in one piece
  const line = s => touring && s.tour ? s.tour : s.text;
  function write(s) {
    ttl.textContent = s.name;
    txt.textContent = '';
    line(s).split(' ').forEach((w, k) => { const sp = document.createElement('span'); sp.textContent = w + ' '; sp.style.setProperty('--w', k); txt.appendChild(sp); });
  }
  // how much room each line needs above the edge the robot sits on (the bubble is narrower inside a scene)
  STOPS.forEach(s => { write(s); s.h = say.offsetHeight + 18; gd.classList.add('is-tour'); s.hT = say.offsetHeight + 18; gd.classList.remove('is-tour'); gd.classList.add('in-stage'); s.hs = say.offsetHeight + 18; gd.classList.remove('in-stage'); });
  write(STOPS[0]);

  function pick() {
    const y = window.innerHeight * 0.55;
    let best = 0;
    STOPS.forEach((s, i) => {
      const r = s.el.getBoundingClientRect();
      if (r.height <= 0) return;
      const f = (y - r.top) / r.height;
      if (f >= s.from && (s.to >= 1 || f < s.to)) best = i;
    });
    return best;
  }
  function wantSpot(i) {
    const s = STOPS[i];
    if (s.anchor && window.innerWidth >= 1024) {
      const a = s.anchor.getBoundingClientRect(), vh = window.innerHeight, edge = a.top - s.lift;
      if (s.host) {
        // in a pinned scene: on top of the caption column, when the stage fills the window and there is room above the captions
        const h = s.host.getBoundingClientRect();
        if (h.top < vh * 0.3 && h.bottom > vh * 0.8 && edge - h.top > s.hs + 8) return s.key;
      } else if (touring ? (edge > navH() + s.hT + (s.roost ? 4 : 70) && edge < vh - 40) : spot === s.key ? (edge > navH() + head() * 0.4 && edge < vh - 40) : (edge > navH() + s.h + 4 && edge < vh - 150)) return s.key;
    }
    if (small) return i % 2 ? 'br' : 'bl';
    if (s.focus && !s.pin) {
      const r = s.focus.getBoundingClientRect(), cx = (r.left + r.width / 2) / window.innerWidth;
      if (r.width > 8 && cx > 0.58) return 'bl';
      if (r.width > 8 && cx < 0.42) return 'br';
    }
    return s.dock;
  }
  function wantStack() {
    const s = STOPS[cur];
    if (small || !s || !s.focus || spot[0] === 'p') return false;
    const f = s.focus.getBoundingClientRect(), vw = document.documentElement.clientWidth, gw = bot.offsetWidth, sw = say.offsetWidth;
    if (f.width < 8 || f.bottom < window.innerHeight - s.h - 30) return false;      // the thing ends above the bubble
    // beside the robot it would cover the thing; on top of the robot it clears it
    if (spot === 'bl') return f.left < 16 + gw + 8 + sw - 12 && f.left > 16 + sw + 8;
    return f.right > vw - 16 - gw - 8 - sw + 12 && f.right < vw - 16 - sw - 8;
  }
  function track(i) {
    const s = STOPS[i], host = s.host || home;
    if (gd.parentNode !== host) host.appendChild(gd);
    gd.classList.toggle('in-stage', !!s.host);
    const a = s.anchor.getBoundingClientRect(), bw = bot.offsetWidth, room = say.offsetWidth + 16;
    const o = s.host ? s.host.getBoundingClientRect() : { left: -window.scrollX, top: -window.scrollY, width: document.documentElement.clientWidth };
    const left = s.align === 'l' ? Math.max(8, Math.min(a.left - o.left, o.width - bw - room))
      : Math.min(Math.max(a.right - o.left - bw - (s.host ? 0 : 22), room), o.width - bw - 8);
    gd.style.left = Math.round(left) + 'px';
    gd.style.top = Math.round(a.top - o.top - s.lift - head()) + 'px';
  }
  function place(sp, i) {
    const perch = sp[0] === 'p';
    gd.classList.toggle('is-left', perch ? STOPS[i].align === 'l' : sp === 'bl');
    gd.classList.toggle('is-perch', perch);
    spot = sp;
    gd.classList.remove('is-stack');
    if (perch) track(i);
    else {
      if (gd.parentNode !== home) home.insertBefore(gd, fly);
      gd.classList.remove('in-stage'); gd.style.left = ''; gd.style.top = '';
    }
  }

  /* pointing: brackets around the thing this stop is about, and the eyes turn toward it */
  function point() {
    const s = STOPS[cur], el = s && !off && gd.classList.contains('is-say') ? s.focus : null;
    const r = el ? el.getBoundingClientRect() : null;
    if (!r || r.width < 8 || r.bottom < navH() || r.top > window.innerHeight) {
      mark.classList.remove('is-on');
      gd.style.setProperty('--ex', gd.classList.contains('is-left') ? '11px' : '-11px'); gd.style.setProperty('--ey', '-2px');
      return;
    }
    const pad = 10, dw = document.documentElement.clientWidth;
    const left = Math.max(3, r.left + window.scrollX - pad), top = r.top + window.scrollY - pad;
    mark.classList.toggle('is-jump', Math.abs(top - markTop) > window.innerHeight || !mark.classList.contains('is-on'));
    markTop = top;
    mark.style.left = left.toFixed(1) + 'px'; mark.style.top = top.toFixed(1) + 'px';
    mark.style.width = Math.min(r.right + window.scrollX + pad, dw - 3) - left + 'px'; mark.style.height = (r.height + pad * 2).toFixed(1) + 'px';
    mark.classList.toggle('is-flat', s.flat);
    mark.classList.add('is-on');
    const b = bot.getBoundingClientRect(), dx = r.left + r.width / 2 - (b.left + b.width / 2);
    const dy = Math.max(r.top, Math.min(window.innerHeight * 0.5, r.bottom)) - (b.top + b.height / 2), m = Math.hypot(dx, dy) || 1;
    gd.style.setProperty('--ex', (dx / m * 11).toFixed(1) + 'px'); gd.style.setProperty('--ey', (dy / m * 5).toFixed(1) + 'px');
  }

  /* flying: a spark with a short tail carries it from where it was to where it is going, over an arc */
  const centre = () => { const r = bot.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height * 0.5]; };
  const onScreen = p => p[0] > -20 && p[0] < window.innerWidth + 20 && p[1] > -20 && p[1] < window.innerHeight + 20;
  function flight(a, b, done) {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (reduce || !fly.animate || d < 70 || !onScreen(a) || !onScreen(b)) { done(); return; }
    const mx = (a[0] + b[0]) / 2, my = Math.max(navH() + 16, Math.min(a[1], b[1]) - Math.min(200, 50 + d * 0.25));
    const N = 18, frames = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N, u = 1 - t;
      frames.push({ transform: 'translate(' + (u * u * a[0] + 2 * u * t * mx + t * t * b[0]).toFixed(1) + 'px,' + (u * u * a[1] + 2 * u * t * my + t * t * b[1]).toFixed(1) + 'px)' });
    }
    const dur = Math.max(440, Math.min(900, d * 0.85)), dots = [...fly.children];
    let over = false;
    const end = () => { if (over) return; over = true; fly.classList.remove('is-on'); dots.forEach(el => el.getAnimations().forEach(x => x.cancel())); done(); };
    fly.classList.add('is-on');
    dots.forEach((el, k) => el.animate(frames, { duration: dur, delay: k * 42, easing: 'cubic-bezier(.45,.05,.3,1)', fill: 'both' }));
    setTimeout(end, dur + 40);
  }

  function quiet() { gd.classList.remove('is-say', 'is-up', 'is-talk', 'is-wave'); gd.classList.add('is-peek'); point(); }
  function show() {
    clearTimeout(hideT);
    bot.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!open) { quiet(); return; }
    gd.classList.remove('is-peek', 'is-talk');
    gd.classList.add('is-up', 'is-say');
    if (!reduce) { void gd.offsetWidth; gd.classList.add('is-talk'); }
    if (cur === 0 && !waved) { waved = true; gd.classList.add('is-wave'); }
    gd.classList.toggle('is-stack', wantStack());
    point();
    // at the window's edge it sits on top of what the visitor is reading, so it says its line and then ducks back to a peek
    if (!playing && spot[0] !== 'p') hideT = setTimeout(quiet, small ? 6500 : 5200 + STOPS[cur].text.length * 45);
    arm();
  }
  function label() {
    const last = cur === STOPS.length - 1;
    playB.textContent = cur <= 0 ? 'Play the tour' : (last ? 'Replay tour' : 'Play tour');
    playB.classList.toggle('is-lead', cur <= 0 || last);
  }
  function go(i, sp) {
    const moving = sp !== spot, vis = gd.classList.contains('is-up') || gd.classList.contains('is-peek');
    const from = moving && spot && vis && !off ? centre() : null;
    busy = true; cur = i;
    clearTimeout(hideT); clearTimeout(tourT);
    gd.classList.remove('is-say', 'is-wave');
    if (moving) gd.classList.remove('is-up', 'is-peek');
    mark.classList.remove('is-on');
    setTimeout(() => {
      if (moving) place(sp, i);
      write(STOPS[i]);
      num.textContent = (i + 1) + ' of ' + STOPS.length;
      bar.style.width = ((i + 1) / STOPS.length * 100).toFixed(1) + '%';
      nextB.textContent = i < STOPS.length - 1 ? 'Next' : 'Back to top';
      backB.disabled = i === 0;
      label(); barState();
      const land = () => { busy = false; if (!off) show(); queue(); };
      if (from) flight(from, centre(), land); else land();
    }, reduce ? 0 : (moving ? 300 : 200));
  }
  function tick() {
    raf = 0;
    if (off || busy || gliding) return;
    const i = forced >= 0 ? forced : pick(), sp = wantSpot(i);
    if (i !== cur || sp !== spot) go(i, sp);
    else { if (spot[0] === 'p') track(i); point(); }
  }
  function queue() { if (!raf) raf = requestAnimationFrame(tick); }

  /* getting to a stop: a plain jump for the bubble's Next and Back, a glide when the tour is driving */
  // the guide remembers where it last put the page; a scroll that ends anywhere else is the visitor taking over
  const scrollToY = y => { window.scrollTo({ top: y, behavior: 'instant' }); autoY = window.scrollY; };
  const lineY = (s, f) => { const r = s.el.getBoundingClientRect(); return r.top + window.scrollY + f * r.height - window.innerHeight * 0.55; };
  function topOf(n) {
    const s = STOPS[n], r = s.el.getBoundingClientRect(), max = document.documentElement.scrollHeight - window.innerHeight;
    const y = s.from > 0 ? r.top + window.scrollY + s.from * r.height - window.innerHeight * 0.55 + 12 : r.top + window.scrollY - navH() + 2;
    return Math.max(0, Math.min(max, y));
  }
  // where the tour puts a stop: a scene at the start of its part; anything else with the thing it explains fully in view, under the tour bar
  function tourTop(n) {
    const s = STOPS[n], vh = window.innerHeight, max = document.documentElement.scrollHeight - vh, clear = navH() + 84;      // clear = below the tour bar and its fade
    let y;
    if (s.scene) y = s.from > 0 ? lineY(s, s.from) + 10 : s.scene.getBoundingClientRect().top + window.scrollY - navH() + 2;
    else if (s.focus) {
      const f = s.focus.getBoundingClientRect(), e = s.el.getBoundingClientRect();
      // the heading and the thing both fit: the heading starts just under the tour bar
      const both = Math.min(e.top + window.scrollY - (clear - 26), f.top + window.scrollY - clear);
      if (s.from === 0 && f.bottom + window.scrollY - both <= vh - 14) y = both;
      else y = f.top + window.scrollY - Math.max(clear, (vh - f.height) / 2);
    } else y = topOf(n);
    // a stop whose robot sits on top of something is framed with room above it for the bubble
    if (s.roost && s.anchor && !small && window.innerWidth >= 1024) y = Math.min(y, s.anchor.getBoundingClientRect().top + window.scrollY - s.lift - (navH() + s.hT + 12));
    return Math.max(0, Math.min(max, y));
  }
  function glide(to, done, fast) {
    const y0 = window.scrollY, d = to - y0, id = ++moveId;
    const dur = fast ? Math.max(350, Math.min(1100, Math.abs(d) * 0.3)) : Math.max(700, Math.min(2600, Math.abs(d) * 0.6));
    if (reduce || Math.abs(d) < 4) { scrollToY(to); done(); return; }
    let t0 = 0;
    gliding = true;
    gd.classList.remove('is-say'); mark.classList.remove('is-on');
    const step = now => {
      if (!gliding || id !== moveId) return;
      if (!t0) t0 = now;
      const t = Math.min(1, (now - t0) / dur), k = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      scrollToY(y0 + d * k);
      if (t < 1) requestAnimationFrame(step); else { gliding = false; done(); }
    };
    requestAnimationFrame(step);
  }
  // a scene is played, not skipped: while its line is on screen the page scrolls slowly through that stop's part of it
  function cruise(to, ms, done) {
    const y0 = window.scrollY, d = to - y0, id = ++moveId;
    let t0 = 0;
    cruising = true;
    const step = now => {
      if (!cruising || id !== moveId) return;
      if (!t0) t0 = now;
      const t = Math.min(1, (now - t0) / ms);
      scrollToY(y0 + d * t);
      if (t < 1) requestAnimationFrame(step); else { cruising = false; done(); }
    };
    requestAnimationFrame(step);
  }

  /* the tour's clock: long enough to read the line at an easy pace, and to see the scene or the demonstration through */
  const readMs = s => Math.max(4200, 1400 + line(s).split(' ').length * 300);
  function clearTimers() { clearTimeout(dwellT); demoT.forEach(clearTimeout); demoT = []; }
  const later = (ms, fn) => demoT.push(setTimeout(() => { if (playing) fn(); }, Math.max(0, ms)));
  const press = sel => { const el = document.querySelector(sel); if (el) el.click(); };
  // show, do not only tell: on a few stops the guide works the control it is talking about. min is the time that needs.
  const DEMOS = {
    rg1: { min: 6500, run: () => later(2600, () => press('.rg-pre:nth-of-type(2)')) },
    rg2: { min: 7000, run: ms => later(ms - 1400, () => press('.rg-pre:nth-of-type(1)')) },
    pv: { min: 8500, run: ms => { later(3000, () => press('.pv-tabs button:nth-of-type(2)')); later(ms - 1500, () => press('.pv-tabs button:nth-of-type(1)')); } },
    lk: { min: 9500, run: () => {} },     // the glass walks the rows by itself
    faq: { min: 8000, run: ms => { later(2200, () => press('#faq details:first-of-type > summary')); later(ms - 900, () => press('#faq details:first-of-type > summary')); } },
  };
  function barState(at) {
    const i = at >= 0 ? at : (forced >= 0 ? forced : Math.max(0, cur));
    tNum.textContent = (i + 1) + (small ? '/' : ' of ') + STOPS.length;
    tName.textContent = STOPS[i].name;
    [...segs.children].forEach((el, k) => { el.classList.toggle('is-done', k < i); el.classList.toggle('is-now', k === i); if (k !== i) el.classList.remove('is-run'); });
    tour.classList.toggle('is-paused', !playing);
    tPlay.setAttribute('aria-label', playing ? 'Pause the tour' : 'Resume the tour');
    tBack.disabled = i === 0; tNext.disabled = i === STOPS.length - 1;
    veil.classList.toggle('is-on', !STOPS[i].scene);      // a pinned scene has its own clear top
  }
  function segRun(ms) {
    const el = segs.children[cur];
    if (!el) return;
    el.style.setProperty('--dw', ms + 'ms'); el.classList.remove('is-run'); void el.offsetWidth; el.classList.add('is-run');
  }
  function arm() {
    if (!playing || off || armed === cur) return;      // armed already: the robot only changed seats
    armed = cur; due = false;
    clearTimers();
    const s = STOPS[cur], demo = DEMOS[s.demo];
    let ms = Math.max(readMs(s), demo ? demo.min : 0), end = null, lead = 1300, run = 0;
    if (s.scene && !reduce) {
      const nx = STOPS[cur + 1];
      end = nx && nx.el === s.el && nx.scene ? lineY(nx, nx.from) + 10 : s.scene.getBoundingClientRect().bottom + window.scrollY - window.innerHeight - 2;
      const dist = end - window.scrollY;
      if (dist > 60) ms = Math.min(20000, Math.max(ms, 2100 + dist / 0.22)); else end = null;      // about 220px a second
    } else if (s.focus && !reduce) {
      // a thing taller than the room it has is read top to bottom: the page drifts up until its last line clears the bubble
      const f = s.focus.getBoundingClientRect(), b = say.getBoundingClientRect(), hit = b.left < f.right && b.right > f.left;
      const room = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
      const dist = Math.min(f.bottom - (hit ? b.top - 16 : window.innerHeight - 16), room);
      if (f.width > 8 && dist > 24) { end = window.scrollY + dist; lead = 1800; run = Math.max(900, dist / 0.11); ms = Math.min(20000, Math.max(ms, 3600 + run)); }      // about 110px a second
    }
    if (demo) demo.run(ms);
    segRun(ms);
    if (end !== null) demoT.push(setTimeout(() => { if (playing) cruise(end, run || ms - lead - 800, () => { if (due && !hover) nextStop(); }); }, lead));
    dwellT = setTimeout(() => { if (cruising || hover) due = true; else nextStop(); }, ms);
  }
  function nextStop() {
    due = false;
    if (!playing) return;
    if (cur + 1 >= STOPS.length) { endTour(); return; }
    travel(cur + 1);
  }
  function travel(n, fast) {
    clearTimers(); cruising = false; gliding = false; moveId++; armed = -1; due = false;
    autoY = window.scrollY;
    const s = STOPS[n], here = STOPS[cur], y = tourTop(n);
    barState(n);
    const land = () => {
      forced = n; barState();
      if (n === cur && wantSpot(n) === spot && !busy) { if (STOPS[n].tour) write(STOPS[n]); show(); } else queue();
    };
    // carrying on through the same scene: the page is already there
    if (here && s.scene && here.el === s.el && n === cur + 1 && Math.abs(y - window.scrollY) < window.innerHeight * 0.4) { land(); return; }
    glide(y, land, fast);
  }
  function setPlay(on) {
    playing = on; gliding = false; cruising = false; due = false; moveId++;
    clearTimers(); armed = -1;
    if (on) {
      grace = performance.now() + 900; autoY = window.scrollY;      // a scroll still coasting when Play was pressed is not the visitor taking over
      if (!touring) { touring = true; tour.hidden = false; veil.hidden = false; gd.classList.add('is-tour'); mark.classList.add('is-tour'); }
      open = true; clearTimeout(hideT);
      if (forced < 0) forced = cur >= 0 ? pick() : 0;
      travel(forced, true);
    } else { barState(); queue(); }
    label();
  }
  function endTour() {
    setPlay(false);
    touring = false; forced = -1;
    tour.hidden = true; veil.hidden = true; veil.classList.remove('is-on'); gd.classList.remove('is-tour'); mark.classList.remove('is-tour');
    if (cur >= 0 && STOPS[cur].tour && !busy) write(STOPS[cur]);
    queue();
  }

  bot.addEventListener('click', () => {
    if (gd.classList.contains('is-say')) { open = false; clearTimeout(hideT); bot.setAttribute('aria-expanded', 'false'); if (playing) setPlay(false); quiet(); }
    else { open = true; show(); }
  });
  nextB.addEventListener('click', () => {
    if (cur + 1 >= STOPS.length) { window.scrollTo({ top: 0 }); return; }
    window.scrollTo({ top: topOf(cur + 1) });
  });
  backB.addEventListener('click', () => { if (cur > 0) window.scrollTo({ top: topOf(cur - 1) }); });
  playB.addEventListener('click', () => { if (cur === STOPS.length - 1) forced = 0; setPlay(true); });
  // the tour bar: skipping keeps the tour in the state it was in, playing or paused
  const skip = d => {
    grace = performance.now() + 700;
    const base = forced >= 0 ? forced : Math.max(0, cur), n = Math.max(0, Math.min(STOPS.length - 1, base + d));
    if (n !== base) travel(n, true);
  };
  tPlay.addEventListener('click', () => setPlay(!playing));
  tNext.addEventListener('click', () => skip(1));
  tBack.addEventListener('click', () => skip(-1));
  tEnd.addEventListener('click', endTour);
  // it waits while the pointer rests on what it is saying
  say.addEventListener('pointerenter', ev => { if (ev.pointerType === 'mouse') hover = true; });
  say.addEventListener('pointerleave', () => { hover = false; if (due && playing && !cruising) { due = false; dwellT = setTimeout(nextStop, 600); } });
  xB.addEventListener('click', () => {
    off = true; remember(true); clearTimeout(hideT); endTour();
    gd.classList.remove('is-say', 'is-up', 'is-peek', 'is-talk', 'is-wave'); gd.classList.add('is-off'); mark.classList.remove('is-on');
    pill.hidden = false; pill.focus();
  });
  pill.addEventListener('click', () => {
    off = false; remember(false); open = true; pill.hidden = true; gd.classList.remove('is-off');
    cur = -1; spot = ''; queue(); bot.focus();
  });
  // the visitor takes over the moment they scroll for themselves: the tour pauses where it is and its bar stays up to resume
  const takeOver = () => {
    if (!touring || performance.now() < grace) return;
    gliding = false; cruising = false; moveId++; forced = -1;
    if (playing) setPlay(false); else queue();
  };
  const mine = ev => gd.contains(ev.target) || tour.contains(ev.target);
  window.addEventListener('wheel', takeOver, { passive: true });
  window.addEventListener('touchmove', ev => { if (!mine(ev)) takeOver(); }, { passive: true });
  window.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && touring) { endTour(); return; }
    if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(ev.key) && !mine(ev)) takeOver();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && playing) setPlay(false); });
  window.addEventListener('scroll', () => { if (touring && forced >= 0 && Math.abs(window.scrollY - autoY) > 3) takeOver(); queue(); }, { passive: true });
  window.addEventListener('resize', queue);
  if (document.readyState === 'complete') queue(); else window.addEventListener('load', queue);
  // closed for good on an earlier visit: only the Guide button shows
  if (off) { gd.classList.add('is-off'); pill.hidden = false; }
  setTimeout(queue, 900); setTimeout(queue, 2600);
})();

})();
