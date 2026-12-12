/**
 * THE CLIENT ROLE (docs/specs/access-control/ONE-APP.md, P6). Clients get one access role, kept as
 * a system row in `access_roles` (`system_key` = `client`). Its boxes are the cards of the client
 * Home, with keys `portal.<card>`. The firm admins and the super admin tick the boxes; a client sees
 * a card only when its box is ticked.
 *
 * Day one: there is no row yet, and no row means every card is on, so every client keeps the Home
 * they have. These boxes only hide cards; the client's own data rules do not change.
 */
export const CLIENT_ROLE_KEY = 'client';
export const CLIENT_ROLE_NAME = 'Client';

export interface PortalCardDef {
  id: string;
  label: string;
}

/** The client Home cards, in the order the Client role panel lists them. */
export const PORTAL_CARDS: readonly PortalCardDef[] = [
  { id: 'journey', label: 'Journey map' },
  { id: 'your_turn', label: 'Action needed' },
  { id: 'needs', label: 'Needs from the company' },
  { id: 'next', label: 'What is next' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'area', label: 'Compliance by area' },
  { id: 'compliances', label: 'Compliance status' },
  { id: 'meetings', label: 'Board meetings' },
  { id: 'ids', label: 'Company IDs' },
  { id: 'registrations', label: 'Registrations' },
  { id: 'holds', label: 'Who holds it now' },
  { id: 'alerts', label: 'Important alerts' },
  { id: 'sbc', label: 'What SBC is doing' },
  { id: 'messages', label: 'Message your lead' },
];

export type PortalCardId = (typeof PORTAL_CARDS)[number]['id'];

export const portalKey = (id: string) => `portal.${id}`;

export const ALL_PORTAL_KEYS: readonly string[] = PORTAL_CARDS.map((c) => portalKey(c.id));

const KNOWN = new Set(ALL_PORTAL_KEYS);

/** Known portal keys only, once each, in catalog order. */
export function normalisePortalKeys(keys: readonly string[] | null | undefined): string[] {
  const set = new Set((keys ?? []).filter((k) => KNOWN.has(k)));
  return ALL_PORTAL_KEYS.filter((k) => set.has(k));
}

/** True when the card is on. Null keys (no Client role row yet) mean every card is on. */
export function portalCardOn(keys: readonly string[] | null | undefined, id: string): boolean {
  if (keys === null || keys === undefined) return true;
  return keys.includes(portalKey(id));
}
