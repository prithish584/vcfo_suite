import { ASSIST_LEAD_IDS, allSubAgents } from '@/lib/assist-agents/catalog';

/**
 * AGENT CHARACTERS (owner taste pass, 4 Dec 2026): every card agent gets its own face, built from
 * five traits, so two agents never look like the same robot in another colour. The traits come from
 * the agent's place in a frozen face order (`FACE_ORDER`), so the same agent always has the same face and neighbours differ
 * in head shape. An id the catalog does not know falls back to a hash of the id.
 */
export interface AgentTraits {
  /** 0 rounded square · 1 circle · 2 hexagon · 3 tall capsule · 4 wide oval · 5 shield */
  head: number;
  /** 0 dots · 1 visor · 2 tall pills · 3 glasses · 4 one lens · 5 calm arcs */
  eyes: number;
  /** 0 smile · 1 grille · 2 small o · 3 teeth · 4 smirk */
  mouth: number;
  /** 0 one antenna · 1 two antennae · 2 ear discs · 3 pointed ears · 4 headphones · 5 sprout */
  top: number;
  /** 0 plain · 1 bow tie · 2 badge · 3 tie · 4 scarf */
  accessory: number;
}

export const HEADS = 6;
export const EYES = 6;
export const MOUTHS = 5;
export const TOPS = 6;
export const ACCESSORIES = 5;

/**
 * The catalog order the faces were first drawn from (4 Dec 2026), frozen so the regroup into
 * leads (5 Dec 2026) does not change any face. Tasks added later and the lead avatars
 * (`lead:<id>`) take the next places, in that order.
 */
const FACE_ORDER: readonly string[] = [
  'spice-a', 'spice-b', 'agile-pro-s', 'emoa', 'eaoa', 'inc-9', 'inc-20a', 'adt-1', 'gst-reg-01', 'udyam', 'iec',
  'shops-establishment', 'pt', 'lut', 'pf-registration', 'esi-registration', 'pan-tan', 'lei', 'trade-licence', 'stpi',
  'trademark', 'clra', 'icegate', 'trademark-renewal', 'fc-gpr', 'fdi-reporting', 'odi-reporting', 'fla-return', 'fc-trs',
  'dir-3-kyc', 'aoc-4', 'mgt-7', 'dpt-3', 'msme-1', 'gstr-1', 'gstr-3b', 'gstr-9', 'gstr-9c', 'pf-ecr', 'esic-return',
  'challan-281', 'tds-return-24q-26q', 'form-16', 'challan-280', 'itr',
];

/** The avatar id of a lead, for `Robot agentId`. */
export const leadAvatarId = (leadId: string) => `lead:${leadId}`;

let order: Map<string, number> | null = null;
function indexOf(id: string): number | null {
  if (!order) {
    const later = allSubAgents().map((t) => t.id).filter((id) => !FACE_ORDER.includes(id));
    order = new Map([...FACE_ORDER, ...later, ...ASSIST_LEAD_IDS.map(leadAvatarId)].map((key, i) => [key, i]));
  }
  return order.get(id) ?? null;
}

function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function traitsFor(agentId: string): AgentTraits {
  const i = indexOf(agentId) ?? hash(agentId) % 900;
  const round = Math.floor(i / (HEADS * TOPS));
  return {
    head: i % HEADS,
    top: Math.floor(i / HEADS) % TOPS,
    eyes: (Math.floor(i / HEADS) + 2 * (i % HEADS) + round) % EYES,
    mouth: (i + Math.floor(i / MOUTHS)) % MOUTHS,
    accessory: (Math.floor(i / 2) + round) % ACCESSORIES,
  };
}
