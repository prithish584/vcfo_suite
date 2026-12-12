import "@testing-library/jest-dom";

// Firm quiet hours (Q10) hold automatic mail between 8 PM and 8 AM India time. The suite must not
// depend on the clock, so holding is off here; the quiet-hours tests turn it on with a fixed time.
process.env.NOTIFICATION_QUIET_HOURS ??= "off";

// Node-environment tests (e.g. server-side PDF rendering) have no window.
if (typeof window !== "undefined") Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});

/**
 * jsdom has no IntersectionObserver. Framer Motion's `useInView` (behind
 * `KpiNumber`'s count-up) needs one, so give every component test a stub that
 * reports "not intersecting" and never fires.
 */
class NoopIntersectionObserver {
  readonly root = null;
  readonly rootMargin = '0px';
  readonly thresholds: ReadonlyArray<number> = [0];
  disconnect() {}
  observe() {}
  unobserve() {}
  takeRecords() {
    return [] as IntersectionObserverEntry[];
  }
}

if (!('IntersectionObserver' in globalThis)) {
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    writable: true,
    configurable: true,
    value: NoopIntersectionObserver,
  });
}

/**
 * The client messages gate (src/lib/notify/outbound-gate.ts) blocks every client address unless
 * `CLIENT_MESSAGES=on`. Transport tests predate it and send to made-up client addresses, so the
 * gate is open by default here. The gate's own tests switch it off with `vi.stubEnv`.
 */
if (process.env.CLIENT_MESSAGES === undefined) process.env.CLIENT_MESSAGES = 'on';
