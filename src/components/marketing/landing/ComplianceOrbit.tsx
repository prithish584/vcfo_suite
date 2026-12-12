"use client";
/**
 * The compliance orbit: a whole financial year of statutory filings drawn as one dial. Five concentric
 * rings are the five bodies of law a company in India answers to, and every point of light on them is a
 * due date. The dial replaces the old single-track year ring (ComplianceRing).
 *
 * It is an instrument, so it behaves like one: hovering a filing reads it out, clicking one opens it in
 * the middle of the dial, the arrow keys walk the year, and the chips above mute a body of law. The data
 * is a sample company's year (orbit-data.ts) drawn as at a fixed date, not live client data.
 *
 * The field keeps its own near-black palette in both landing themes, because the points only glow against
 * a dark ground; the copy and the chrome around it follow the page theme like everything else.
 */
import * as React from "react";
import { reduceMotion } from "./landing-motion";
import { ORBIT_META } from "./orbit-data";
import {
  AS_AT,
  FY_END,
  FY_START,
  MON,
  MONTH_NAME,
  RINGS,
  STATUS_LABEL,
  at,
  cadence,
  countsByLaw,
  flowOf,
  formOf,
  GROUPS,
  type Group,
  type LawKey,
  longDate,
  seriesOf,
  shortDate,
  totals,
} from "./orbit-model";

/* ------------------------------------------------------------------ geometry */

const OC = 450;        // the centre of the 900 x 900 field
const CORE = 118;      // the hub
const RING0 = 192;     // the innermost law ring
const RGAP = 47;       // the gap between rings
const RM = 406;        // where the month band starts
const ML = 432;        // where a month label sits
const TOP = -Math.PI / 2;

const ringRadius = (k: LawKey) => RING0 + RINGS.findIndex((r) => r.key === k) * RGAP;
/** A date's angle on the dial: the financial year opens at the top and runs clockwise. */
const angleOf = (iso: string) => ((at(iso) - FY_START) / (FY_END - FY_START)) * 2 * Math.PI + TOP;
const monthAngle = (m: number) => TOP + (m / 12) * 2 * Math.PI;
/** Fixed decimals, so the server and the browser print the same coordinates. */
const px = (r: number, a: number) => (OC + r * Math.cos(a)).toFixed(2);
const py = (r: number, a: number) => (OC + r * Math.sin(a)).toFixed(2);

function annulus(r0: number, r1: number, a0: number, a1: number): string {
  const big = a1 - a0 > Math.PI ? 1 : 0;
  return (
    `M${px(r0, a0)} ${py(r0, a0)} A${r0} ${r0} 0 ${big} 1 ${px(r0, a1)} ${py(r0, a1)}` +
    ` L${px(r1, a1)} ${py(r1, a1)} A${r1} ${r1} 0 ${big} 0 ${px(r1, a0)} ${py(r1, a0)} Z`
  );
}

/** Dial position 0 is April, so the dial reads as the Indian financial year. */
const calendarMonth = (dialMonth: number) => (dialMonth + 3) % 12;
const AS_AT_MONTH = new Date(AS_AT).getUTCMonth();
const AS_AT_DIAL_MONTH = (AS_AT_MONTH + 9) % 12;

/** The radius of a point, and so how loudly it speaks. */
const dotRadius = (g: Group) =>
  g.st === "over" ? 6.4 : g.st === "due" || g.st === "you" ? 5.6 : g.st === "filed" ? 3.4 : 4.8;

const dotFill = (g: Group) =>
  g.st === "filed" ? "var(--orb-filed)" : g.st === "over" ? "var(--orb-over)" : `var(--orb-${g.law})`;

/* --------------------------------------------------------------------- dial */

type DialProps = {
  visible: Group[];
  sel: number;
  pinnedMonth: number | null;
  hoverMonth: number | null;
  muted: ReadonlySet<LawKey>;
  onPick: (i: number) => void;
  onHover: (i: number, e: React.MouseEvent) => void;
  onLeave: () => void;
  onMonth: (m: number | null, pin: boolean) => void;
};

/**
 * The dial is memoised: a tooltip moving over it must not redraw two hundred points, so only a
 * change of selection, of a muted law or of the lit month gets through to here.
 */
const Dial = React.memo(function Dial({
  visible,
  sel,
  pinnedMonth,
  hoverMonth,
  muted,
  onPick,
  onHover,
  onLeave,
  onMonth,
}: DialProps) {
  const lit = pinnedMonth ?? hoverMonth;
  const asAtAngle = angleOf(ORBIT_META.asAt);
  const overdueLabels: React.ReactElement[] = [];

  return (
    <svg
      className="orb-svg"
      viewBox="0 0 900 900"
      role="application"
      aria-label={
        "The financial year as a dial. Five rings are the five bodies of law; each point is a statutory filing on its due date. " +
        "Move between filings with the arrow keys and open one with Enter."
      }
      onMouseLeave={onLeave}
    >
      {/* Both themes' gradients are declared; the stylesheet points --orb-hub-fill and --orb-glow-fill
          at the pair the current theme wants, so the dial turns over with the rest of the page. */}
      <defs>
        <radialGradient id="orb-hub-dark" cx="50%" cy="38%" r="72%">
          <stop offset="0%" stopColor="rgba(32,54,100,.92)" />
          <stop offset="100%" stopColor="rgba(8,13,28,.94)" />
        </radialGradient>
        <radialGradient id="orb-hub-light" cx="50%" cy="34%" r="74%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#e4ecf7" />
        </radialGradient>
        <radialGradient id="orb-glow-dark" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(96,160,255,.20)" />
          <stop offset="100%" stopColor="rgba(96,160,255,0)" />
        </radialGradient>
        <radialGradient id="orb-glow-light" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(31,95,191,.09)" />
          <stop offset="100%" stopColor="rgba(31,95,191,0)" />
        </radialGradient>
      </defs>

      {/* the glow that lifts the instrument off its ground */}
      <circle className="orb-glow" cx={OC} cy={OC} r={RM} />

      {/* the four quarters: the ones already behind us sit a shade lighter */}
      {[0, 1, 2, 3].map((q) => (
        <path
          key={`q${q}`}
          className={`orb-quarter${q < Math.floor(AS_AT_DIAL_MONTH / 3) ? " past" : ""}`}
          d={annulus(CORE + 4, RM, monthAngle(q * 3), monthAngle(q * 3 + 3))}
        />
      ))}

      {/* a wedge per month, lit while the month is hovered or pinned */}
      {Array.from({ length: 12 }, (_, m) => (
        <path
          key={`w${m}`}
          className={`orb-wedge${m === lit ? " on" : ""}`}
          d={annulus(CORE + 4, RM, monthAngle(m), monthAngle(m + 1))}
          onMouseEnter={() => onMonth(m, false)}
        />
      ))}

      {/* month and quarter spokes */}
      {Array.from({ length: 12 }, (_, m) => {
        const a = monthAngle(m);
        return (
          <line
            key={`s${m}`}
            className={`orb-spoke${m % 3 === 0 ? " q" : ""}`}
            x1={px(CORE + 4, a)}
            y1={py(CORE + 4, a)}
            x2={px(RM, a)}
            y2={py(RM, a)}
          />
        );
      })}

      {/* the five rings of law */}
      {RINGS.map((r, i) => (
        <circle
          key={r.key}
          className={`orb-ring${muted.has(r.key) ? " muted" : ""}`}
          cx={OC}
          cy={OC}
          r={RING0 + i * RGAP}
          style={{ stroke: `var(--orb-${r.key})` }}
        />
      ))}

      {/* the month band: each pill picks its month out of the year */}
      {Array.from({ length: 12 }, (_, m) => {
        const am = monthAngle(m + 0.5);
        const cm = calendarMonth(m);
        const lx = Number(px(ML, am));
        const ly = Number(py(ML, am));
        return (
          <g
            key={`m${m}`}
            className={`orb-mhit${m === lit ? " on" : ""}`}
            tabIndex={0}
            role="button"
            aria-pressed={m === pinnedMonth}
            aria-label={`${MONTH_NAME[cm]}: pick this month out of the year`}
            onClick={() => onMonth(m, true)}
            onMouseEnter={() => onMonth(m, false)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onMonth(m, true);
              }
            }}
          >
            <path d={annulus(RM + 2, RM + 46, monthAngle(m) + 0.012, monthAngle(m + 1) - 0.012)} fill="transparent" />
            <rect className="orb-mpill" x={(lx - 27).toFixed(1)} y={(ly - 14).toFixed(1)} width="54" height="28" rx="14" />
            <text
              className={`orb-month${cm === AS_AT_MONTH ? " now" : ""}`}
              x={lx.toFixed(1)}
              y={(ly + 4.5).toFixed(1)}
              textAnchor="middle"
            >
              {MON[cm].toUpperCase()}
            </text>
          </g>
        );
      })}

      {/* each ring says which law it is, just off the top spoke so it never sits on a point */}
      {RINGS.map((r, i) => (
        <text
          key={`t${r.key}`}
          className="orb-ringtag"
          x={OC + 9}
          y={OC - (RING0 + i * RGAP) - 7}
          style={{ stroke: "var(--orb-bg)", fill: `var(--orb-${r.key})`, opacity: muted.has(r.key) ? 0.3 : 0.9 }}
        >
          {r.tag}
        </text>
      ))}

      {/* where the year stands */}
      <line
        className="orb-hand"
        x1={px(CORE + 4, asAtAngle)}
        y1={py(CORE + 4, asAtAngle)}
        x2={px(RM + 2, asAtAngle)}
        y2={py(RM + 2, asAtAngle)}
      />
      <circle className="orb-hand-cap" cx={px(RM + 2, asAtAngle)} cy={py(RM + 2, asAtAngle)} r="3.6" />

      {/* the filings */}
      <g className="orb-dots">
        {visible.map((g, i) => {
          const r = ringRadius(g.law);
          const a = angleOf(g.d);
          const x = px(r, a);
          const y = py(r, a);
          const rad = dotRadius(g);
          const dim = lit !== null && (new Date(at(g.d)).getUTCMonth() + 9) % 12 !== lit;
          if (g.st === "over") {
            const left = Math.cos(a) < 0;
            overdueLabels.push(
              <text
                key={`l${i}`}
                className="orb-overlabel"
                x={(Number(x) + (left ? -16 : 16)).toFixed(1)}
                y={(Number(y) + 4).toFixed(1)}
                textAnchor={left ? "end" : "start"}
              >
                OVERDUE
              </text>,
            );
          }
          return (
            <g key={`${g.law}-${g.d}`} className={`orb-dotg${dim ? " dim" : ""}`} style={{ "--i": i } as React.CSSProperties}>
              {g.st === "over" && <circle className="orb-halo" cx={x} cy={y} r={rad + 7} />}
              {(g.st === "due" || g.st === "you") && <circle className="orb-duering" cx={x} cy={y} r={rad + 4.5} />}
              <circle className={`orb-sel${i === sel ? " on" : ""}`} cx={x} cy={y} r={rad + 7.5} />
              <circle className={`orb-dot ${g.st}`} cx={x} cy={y} r={rad} style={{ fill: dotFill(g) }} />
              <circle
                className="orb-hit"
                cx={x}
                cy={y}
                r="13"
                tabIndex={i === sel ? 0 : -1}
                role="button"
                aria-label={`${g.lead.t}, ${longDate(g.d)}. ${STATUS_LABEL[g.st]}.`}
                onClick={() => onPick(i)}
                onMouseMove={(e) => onHover(i, e)}
              />
            </g>
          );
        })}
      </g>
      {overdueLabels}

      {/* the hub holds the year itself */}
      <circle className="orb-hub" cx={OC} cy={OC} r={CORE} />
      <text className="orb-hub-k" x={OC} y={OC - 46} textAnchor="middle">
        FY {ORBIT_META.fyLabel}
      </text>
      <text className="orb-hub-n" x={OC} y={OC + 12} textAnchor="middle">
        {totals().filings}
      </text>
      <text className="orb-hub-s" x={OC} y={OC + 35} textAnchor="middle">
        statutory filings
      </text>
      <text className="orb-hub-s faint" x={OC} y={OC + 53} textAnchor="middle">
        across five bodies of law
      </text>
    </svg>
  );
});

/* -------------------------------------------------------------------- popup */

function Popup({
  group,
  index,
  count,
  onClose,
  onStep,
  onJump,
  onDemo,
}: {
  group: Group;
  index: number;
  count: number;
  onClose: () => void;
  onStep: (delta: number) => void;
  onJump: (g: Group) => void;
  onDemo: () => void;
}) {
  const card = React.useRef<HTMLDivElement>(null);
  const row = group.lead;
  const form = formOf(row);
  const flow = flowOf(row);
  const series = seriesOf(group);
  const place = Math.max(0, series.indexOf(group));
  const law = RINGS.find((r) => r.key === group.law)!;
  const penalty = row.pen ?? flow?.pen;

  React.useEffect(() => {
    card.current?.focus();
  }, [group]);

  return (
    <div className="orb-pop-wrap">
      {/* The dial behind the card is dimmed, and a click on it closes the filing. Escape does the same. */}
      <button className="orb-scrim" type="button" onClick={onClose} tabIndex={-1} aria-label="Close this filing" />
      <div className="orb-pop" role="dialog" aria-label={`${row.t}, due ${longDate(group.d)}`} ref={card} tabIndex={-1}>
        <header className="orb-pop-top">
          <div className="orb-pop-meta">
            <span className="orb-law" style={{ "--c": `var(--orb-${group.law})` } as React.CSSProperties}>
              {law.name}
            </span>
            <span className={`orb-state ${group.st}`}>{STATUS_LABEL[group.st]}</span>
            <span className="orb-pop-date">{longDate(group.d)}</span>
          </div>
          <button className="orb-x" type="button" onClick={onClose} aria-label="Close this filing">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <h3 className="orb-pop-title">{row.t}</h3>
        </header>

        <div className="orb-pop-body">
          <div className="orb-facts">
            <div>
              <span>Instrument</span>
              <b>{form.code ?? `${row.act} filing`}</b>
            </div>
            <div>
              <span>Filed with</span>
              <b>{form.auth}</b>
            </div>
            <div>
              <span>How often</span>
              <b>{form.known ? cadence(series.length) : "—"}</b>
            </div>
            <div>
              <span>Where</span>
              <b>{form.portal}</b>
            </div>
          </div>

          {(form.blurb || flow?.what) && (
            <section className="orb-sec">
              <h4>What this filing is</h4>
              <p>{form.blurb ?? flow?.what}</p>
              {form.blurb && flow?.what && <p className="orb-sec-more">{flow.what}</p>}
            </section>
          )}

          {series.length > 1 && (
            <section className="orb-sec">
              <h4>This one in the year</h4>
              <p className="orb-place">
                Number <b>{place + 1}</b> of <b>{series.length}</b> this financial year.
              </p>
              <div className="orb-series">
                {series.map((s) => (
                  <button
                    key={`${s.law}-${s.d}`}
                    type="button"
                    className={`orb-sd ${s.st}${s === group ? " now" : ""}`}
                    title={`${longDate(s.d)}: ${STATUS_LABEL[s.st]}`}
                    onClick={() => onJump(s)}
                  >
                    <i aria-hidden="true" />
                    {shortDate(s.d)}
                  </button>
                ))}
              </div>
            </section>
          )}

          {row.needs && (
            <section className="orb-sec">
              <p className="orb-needs">
                <b>Needed from you:</b> {row.needs}
              </p>
            </section>
          )}

          {flow?.docs?.length ? (
            <section className="orb-sec">
              <h4>Papers it needs</h4>
              <ul className="orb-docs">
                {flow.docs.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </section>
          ) : null}

          {penalty && (
            <section className="orb-sec">
              <h4>If it slips</h4>
              <p className="orb-pen">{penalty}</p>
            </section>
          )}

          {group.items.length > 1 && (
            <section className="orb-sec">
              <h4>Also due that day</h4>
              <ul className="orb-docs">
                {group.items.slice(1).map((r) => (
                  <li key={r.t}>{r.t}</li>
                ))}
              </ul>
            </section>
          )}

          {flow?.steps?.length ? (
            <details className="orb-proc">
              <summary>Who touches it, in order</summary>
              <div className="orb-chain">
                {flow.steps.map(([who, text, note, state]) => (
                  <div className={`orb-step ${state ?? ""}`} key={`${who}-${text}`}>
                    <span className={`orb-who ${who}`}>{who}</span>
                    <span className="orb-step-x">
                      <p>
                        {text}
                        {state === "done" && <span className="orb-tick">{"✓ DONE"}</span>}
                      </p>
                      {note ? <small>{note}</small> : null}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </div>

        <footer className="orb-pop-nav">
          <button type="button" onClick={() => onStep(-1)} aria-label="The filing before this one">
            &larr; Earlier
          </button>
          <button type="button" onClick={() => onStep(1)} aria-label="The filing after this one">
            Later &rarr;
          </button>
          <span className="orb-pop-pos">
            {index + 1} of {count}
          </span>
          <button className="orb-demo" type="button" onClick={onDemo}>
            See it in the portal
          </button>
        </footer>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- orbit */

/** The dial rests on the filing that matters most, so the section is complete before anything is touched. */
const OPENS_ON = Math.max(0, GROUPS.findIndex((g) => g.st === "over"));
/** The year does not change under the page, so its counts are read once. */
const COUNTS = countsByLaw();
const SUM = totals();

export function ComplianceOrbit({ onDemo }: { onDemo: () => void }) {
  const [muted, setMuted] = React.useState<ReadonlySet<LawKey>>(() => new Set<LawKey>());
  const [sel, setSel] = React.useState(OPENS_ON);
  const [open, setOpen] = React.useState(false);
  const [pinnedMonth, setPinnedMonth] = React.useState<number | null>(null);
  const [hoverMonth, setHoverMonth] = React.useState<number | null>(null);
  const [tip, setTip] = React.useState<{ i: number; x: number; y: number } | null>(null);
  const box = React.useRef<HTMLDivElement>(null);

  const visible = React.useMemo(() => GROUPS.filter((g) => !muted.has(g.law)), [muted]);

  const clamp = React.useCallback((i: number) => Math.max(0, Math.min(i, visible.length - 1)), [visible.length]);

  const pick = React.useCallback(
    (i: number) => {
      setSel(clamp(i));
      setOpen(true);
      setTip(null);
    },
    [clamp],
  );

  const hover = React.useCallback((i: number, e: React.MouseEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setTip({ i, x: e.clientX - r.left, y: e.clientY - r.top });
  }, []);

  const leave = React.useCallback(() => {
    setTip(null);
    setHoverMonth(null);
  }, []);

  const month = React.useCallback((m: number | null, pin: boolean) => {
    if (pin) setPinnedMonth((cur) => (cur === m ? null : m));
    else setHoverMonth(m);
  }, []);

  const step = React.useCallback(
    (delta: number) => {
      setSel((cur) => {
        const next = cur + delta;
        return next < 0 ? visible.length - 1 : next >= visible.length ? 0 : next;
      });
    },
    [visible.length],
  );

  const jump = React.useCallback(
    (g: Group) => {
      const i = visible.indexOf(g);
      if (i >= 0) setSel(i);
    },
    [visible],
  );

  const toggleLaw = (k: LawKey) => {
    setMuted((cur) => {
      const next = new Set(cur);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      // Never blank the instrument: the last ring standing cannot be muted.
      if (next.size === RINGS.length) next.delete(k);
      return next;
    });
    setSel(0);
  };

  // The dial itself takes the arrow keys, so a filing can be walked without the mouse.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && open) {
      setOpen(false);
      return;
    }
    if (!(e.target as Element).closest?.(".orb-hit")) return;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      step(1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen(true);
    }
  };

  // A filing opens in the middle of the dial, so bring the dial to the middle of the screen with it.
  React.useEffect(() => {
    if (!open) return;
    box.current?.scrollIntoView({ block: "center", behavior: reduceMotion() ? "auto" : "smooth" });
  }, [open]);

  // Keep the keyboard on the selected point as the selection moves, but never pull focus out of the card.
  React.useEffect(() => {
    if (open) return;
    const el = box.current?.querySelector<SVGElement>(".orb-hit[tabindex='0']");
    if (el && box.current?.contains(document.activeElement) && document.activeElement !== el) el.focus();
  }, [sel, open]);

  const current = visible[clamp(sel)];
  const tipGroup = tip ? visible[tip.i] : null;

  return (
    <div className="orbit">
      <div className="orb-head reveal">
        <p className="orb-tag">
          <i aria-hidden="true" />
          {ORBIT_META.entity} &middot; a sample year &middot; drawn as at {longDate(ORBIT_META.asAt)}
        </p>
        <div className="orb-figs">
          {(
            [
              [SUM.filings, "filings in the year"],
              [SUM.laws, "bodies of law"],
              [SUM.filed, "filed so far"],
              [SUM.next7, "due in the next 7 days"],
              [SUM.overdue, "overdue right now"],
            ] as const
          ).map(([v, label]) => (
            <div className="orb-fig" key={label}>
              <b>{v}</b>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="orb-chips reveal">
        {RINGS.map((r) => (
          <button
            key={r.key}
            type="button"
            className="orb-chip"
            aria-pressed={!muted.has(r.key)}
            style={{ "--c": `var(--orb-${r.key})` } as React.CSSProperties}
            onClick={() => toggleLaw(r.key)}
          >
            <i aria-hidden="true" />
            {r.name}
            <b>{COUNTS[r.key]}</b>
          </button>
        ))}
        {pinnedMonth !== null && (
          <button type="button" className="orb-chip clear" onClick={() => setPinnedMonth(null)}>
            {MONTH_NAME[calendarMonth(pinnedMonth)]} only &times;
          </button>
        )}
      </div>

      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the dial is the keyboard surface for the points inside it, each of which is a focusable role="button" */}
      <div className="orb-field reveal" data-reveal="orbit" onKeyDown={onKeyDown} role="group" aria-label="The compliance orbit">
        <div className="orb-box" ref={box}>
          <Dial
            visible={visible}
            sel={clamp(sel)}
            pinnedMonth={pinnedMonth}
            hoverMonth={hoverMonth}
            muted={muted}
            onPick={pick}
            onHover={hover}
            onLeave={leave}
            onMonth={month}
          />

          {tip && tipGroup && !open && (
            <div className="orb-tip" style={{ left: tip.x, top: tip.y }} aria-hidden="true">
              <span className="d">{longDate(tipGroup.d)}</span>
              <span className="t">{tipGroup.lead.t}</span>
              <span className="m">
                {[
                  formOf(tipGroup.lead).code
                    ? `${formOf(tipGroup.lead).code} · ${formOf(tipGroup.lead).auth}`
                    : formOf(tipGroup.lead).auth,
                  seriesOf(tipGroup).length > 1 ? `${cadence(seriesOf(tipGroup).length).toLowerCase()} this year` : "",
                  tipGroup.items.length > 1 ? `+${tipGroup.items.length - 1} more that day` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <span className="o">Click to open</span>
            </div>
          )}

          {open && current && (
            <Popup
              group={current}
              index={clamp(sel)}
              count={visible.length}
              onClose={() => setOpen(false)}
              onStep={step}
              onJump={jump}
              onDemo={onDemo}
            />
          )}
        </div>

        <div className="orb-legend">
          <span>
            <i className="k-over" />
            Overdue
          </span>
          <span>
            <i className="k-due" />
            Due within 7 days
          </span>
          <span>
            <i className="k-soon" />
            Still to come
          </span>
          <span>
            <i className="k-filed" />
            Already filed
          </span>
          <span>
            <i className="k-hand" />
            Where the year stands
          </span>
        </div>
      </div>

      <p className="orb-hint">
        Click any point to open the filing: what it is, who it is filed with, how often it comes round and what it
        costs if it slips. Click a month to pick it out, or mute a body of law above. Filings of one law that fall due
        on the same day share a point, so {SUM.filings} filings draw as {SUM.dots} points.
      </p>
    </div>
  );
}
