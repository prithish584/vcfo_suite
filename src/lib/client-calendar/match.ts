import type { ClientCalendarClient } from './parse';

/** How the workbook's client was matched with the project. */
export type ClientMatch = 'cin' | 'pan' | 'name' | 'mismatch' | 'none';

const nameKey = (value: string) =>
  value
    .toLowerCase()
    .replace(/\b(private|pvt|limited|ltd|llp|india)\b/g, '')
    .replace(/[^a-z0-9]/g, '');

/**
 * Whether the workbook is this project's client: CIN / LLPIN first, then PAN, then the company
 * name (with "Private", "Limited", "LLP" and "India" left out) when the project has neither saved.
 * Both sides are expected in upper case with no spaces.
 */
export function matchClient(
  client: ClientCalendarClient | null,
  project: { cin: string; pan: string; companyName: string },
): { match: ClientMatch; note: string } {
  if (!client) return { match: 'none', note: 'The workbook names no client.' };
  if (client.cin && project.cin) {
    return client.cin === project.cin
      ? { match: 'cin', note: `Matched by CIN / LLPIN ${project.cin}.` }
      : { match: 'mismatch', note: `The workbook is for CIN / LLPIN ${client.cin}, but this client's is ${project.cin}.` };
  }
  if (client.pan && project.pan) {
    return client.pan === project.pan
      ? { match: 'pan', note: `Matched by PAN ${project.pan}.` }
      : { match: 'mismatch', note: `The workbook is for PAN ${client.pan}, but this client's is ${project.pan}.` };
  }
  if (client.name && nameKey(client.name) && nameKey(client.name) === nameKey(project.companyName)) {
    return { match: 'name', note: 'Matched by company name only: the project has no CIN or PAN saved to compare.' };
  }
  return {
    match: 'mismatch',
    note: `The workbook is for ${client.name || 'another client'}, and its CIN and PAN could not be checked against this client.`,
  };
}
