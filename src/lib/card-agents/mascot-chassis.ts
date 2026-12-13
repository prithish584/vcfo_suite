/**
 * AGENT MASCOT CHASSIS (owner, 13 Dec 2026: "take the TP Doc Gen AI avatars and build the same
 * for us, in our colours"). Every agent is one family: a brushed-metal head with a dark visor and
 * the three ascending VCFO bars. What tells agents apart is the chassis (the head shape and what
 * sits on top of it) and the accent token. Pure geometry, client-safe.
 *
 * Geometry is on a 120-wide grid. `head` is [x, y, width, height, corner radius].
 */
export type MascotChassis = 'host' | 'hopper' | 'dish' | 'binder' | 'page' | 'flag';

export const MASCOT_CHASSIS: readonly MascotChassis[] = ['host', 'hopper', 'dish', 'binder', 'page', 'flag'];

export interface ChassisShape {
  head: readonly [number, number, number, number, number];
  /** Side ear pods (the narrow heads have none). */
  ears: boolean;
  /** How far below the head top the visor starts. */
  visorTop: number;
}

export const CHASSIS: Record<MascotChassis, ChassisShape> = {
  /** VCFO, the host: round head with twin aerials. */
  host: { head: [30, 40, 60, 56, 28], ears: true, visorTop: 11 },
  /** Intake: a tall capsule with an in-tray on top that holds a document. */
  hopper: { head: [38, 36, 44, 64, 20], ears: false, visorTop: 14 },
  /** Applicability: a wide head with a dish that listens for which laws apply. */
  dish: { head: [26, 46, 68, 48, 14], ears: true, visorTop: 11 },
  /** Calendar: a square head with an accent band and two binder rings. */
  binder: { head: [32, 44, 56, 52, 10], ears: true, visorTop: 11 },
  /** Drafter: a narrow page with a folded corner and a pen. */
  page: { head: [40, 34, 40, 68, 6], ears: false, visorTop: 16 },
  /** Reporter: a rounded head with a pole and pennant. */
  flag: { head: [32, 42, 56, 56, 18], ears: true, visorTop: 11 },
};

/** The bottom of a chassis's head on the 120 grid. */
export function headBottom(chassis: MascotChassis): number {
  const [, y, , h] = CHASSIS[chassis].head;
  return y + h;
}
