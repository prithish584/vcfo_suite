/**
 * DEMO SLOTS — the times a visitor can book for a VCFO Suite demo (17 Dec 2026). Our own small
 * calendar, so no Calendly or Bookings account is needed.
 *
 * Slots are 30 minutes, Monday to Friday, inside the windows in `DEMO_BOOKING_HOURS` (IST,
 * default "11:00-13:00,15:00-18:00"), over the next `DEMO_BOOKING_DAYS` working days (default
 * 10, today counts while it has a slot left). A slot needs `DEMO_BOOKING_LEAD_MINUTES` notice
 * (default 120). India has no daylight saving, so IST is always UTC+05:30.
 *
 * Holidays are closed (17 Dec 2026): no slot is offered on one, and a holiday does not count as
 * a working day. Two lists, both checked here, so the picker and every booking route agree:
 * - `NATIONAL_HOLIDAYS` below: India's fixed-date holidays, every year. Edit this list in code.
 * - The firm's own holidays, from Firm settings > Holidays (`firm_settings.holidays`), which
 *   admins maintain in the app. Routes load them with `liveDemoBookingConfig`
 *   (`src/lib/growth/demo-booking-config.ts`) and pass them in `cfg.holidays`.
 *
 * Pure: the route and the page pass `now`, the booked slots and the firm holidays in.
 */

type Env = Record<string, string | undefined>;

export const DEMO_SLOT_MINUTES = 30;
const IST_OFFSET_MIN = 330;
const DAY_MS = 86_400_000;

export interface DemoBookingConfig {
  /** Minutes after IST midnight, [start, end). */
  windows: Array<{ start: number; end: number }>;
  days: number;
  leadMinutes: number;
  /** The firm's holidays as IST days, "YYYY-MM-DD" (Firm settings > Holidays). */
  holidays: string[];
}

/** India's fixed-date holidays (month-day), closed for demos every year. */
export const NATIONAL_HOLIDAYS: ReadonlyArray<{ monthDay: string; label: string }> = [
  { monthDay: '01-26', label: 'Republic Day' },
  { monthDay: '08-15', label: 'Independence Day' },
  { monthDay: '10-02', label: 'Gandhi Jayanti' },
  { monthDay: '12-25', label: 'Christmas' },
];

const NATIONAL_MONTH_DAYS = new Set(NATIONAL_HOLIDAYS.map((h) => h.monthDay));

/** True when the IST day "YYYY-MM-DD" is a national or firm holiday. */
export function isDemoHoliday(dayKey: string, holidays: readonly string[] = []): boolean {
  return NATIONAL_MONTH_DAYS.has(dayKey.slice(5)) || holidays.includes(dayKey);
}

const DEFAULT_HOURS = '11:00-13:00,15:00-18:00';

function minutesOf(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59) return null;
  return h * 60 + min;
}

/** "11:00-13:00,15:00-18:00" as windows; bad parts are dropped. */
export function parseBookingHours(raw: string): DemoBookingConfig['windows'] {
  const out: DemoBookingConfig['windows'] = [];
  for (const part of raw.split(',')) {
    const [a, b] = part.split('-');
    const start = a ? minutesOf(a) : null;
    const end = b ? minutesOf(b) : null;
    if (start !== null && end !== null && end > start) out.push({ start, end });
  }
  return out.sort((x, y) => x.start - y.start);
}

function intEnv(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

export function demoBookingConfig(env: Env = process.env): DemoBookingConfig {
  const windows = parseBookingHours(env.DEMO_BOOKING_HOURS?.trim() || DEFAULT_HOURS);
  return {
    windows: windows.length ? windows : parseBookingHours(DEFAULT_HOURS),
    days: intEnv(env.DEMO_BOOKING_DAYS, 10, 1, 60),
    leadMinutes: intEnv(env.DEMO_BOOKING_LEAD_MINUTES, 120, 0, 7 * 24 * 60),
    holidays: [],
  };
}

/** The UTC ms of IST midnight on the IST day that holds `ms`. */
function istMidnight(ms: number): number {
  const shifted = ms + IST_OFFSET_MIN * 60_000;
  return shifted - (shifted % DAY_MS) - IST_OFFSET_MIN * 60_000;
}

/** 0 Sunday … 6 Saturday, for the IST day starting at `midnightMs`. */
function istWeekday(midnightMs: number): number {
  return new Date(midnightMs + IST_OFFSET_MIN * 60_000).getUTCDay();
}

/** Every offered slot start (ISO, UTC), oldest first, before taking booked ones out. */
export function demoSlots(now: Date, cfg: DemoBookingConfig = demoBookingConfig()): string[] {
  const earliest = now.getTime() + cfg.leadMinutes * 60_000;
  const out: string[] = [];
  let day = istMidnight(now.getTime());
  let counted = 0;
  for (let guard = 0; counted < cfg.days && guard < cfg.days * 3 + 14 + cfg.holidays.length + NATIONAL_HOLIDAYS.length; guard++, day += DAY_MS) {
    const wd = istWeekday(day);
    if (wd === 0 || wd === 6) continue;
    if (isDemoHoliday(new Date(day + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10), cfg.holidays)) continue;
    const starts: string[] = [];
    for (const w of cfg.windows) {
      for (let m = w.start; m + DEMO_SLOT_MINUTES <= w.end; m += DEMO_SLOT_MINUTES) {
        const at = day + m * 60_000;
        if (at >= earliest) starts.push(new Date(at).toISOString());
      }
    }
    if (starts.length) {
      out.push(...starts);
      counted += 1;
    }
  }
  return out;
}

/** The same instant written the same way, so a booked slot matches an offered one. */
export function normaliseSlot(iso: string): string | null {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** Offered slots with the booked ones taken out. */
export function freeDemoSlots(now: Date, booked: string[], cfg: DemoBookingConfig = demoBookingConfig()): string[] {
  const taken = new Set(booked.map(normaliseSlot).filter((s): s is string => Boolean(s)));
  return demoSlots(now, cfg).filter((s) => !taken.has(s));
}

/** True when `iso` is a slot on offer now (free or not). */
export function isOfferedSlot(iso: string, now: Date, cfg: DemoBookingConfig = demoBookingConfig()): boolean {
  const s = normaliseSlot(iso);
  return Boolean(s) && demoSlots(now, cfg).includes(s!);
}

const IST = 'Asia/Kolkata';

/** "Mon, 21 Dec 2026" in IST. */
export function istDay(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: IST, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    .format(new Date(iso))
    .replace(/^(\w+) /, '$1, ');
}

/** "11:30 AM" in IST. */
export function istClock(iso: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: IST, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso));
}

/** "Mon, 21 Dec 2026, 11:30 AM IST". */
export function istSlotLabel(iso: string): string {
  return `${istDay(iso)}, ${istClock(iso)} IST`;
}

/** The IST day key ("2026-12-21") a slot falls on, for grouping slots by day. */
export function istDayKey(iso: string): string {
  return new Date(Date.parse(iso) + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}
