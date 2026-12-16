/**
 * Picks where an uploaded file goes inside a client's SharePoint folder (upload mirror, Dec 2026).
 * Pure: it works on folder names the job has already listed, so tests need no Graph. The rules
 * are data in src/data/sharepoint-upload-map.ts.
 *
 *   Clients/<Client>/<Client - Service>/<Topic>/<FY 2026-27>/<2026-12 Dec>/<label>/<file>
 *
 * With no matching service folder the file goes to `VCFO Suite Uploads/<fallback>/...` instead, so
 * a person can move it later. Nothing here ever names a file that is already there; the upload asks
 * SharePoint to rename on a clash.
 */
import {
  FORM_SERVICE_RULES,
  MIRROR_FALLBACK_FOLDER,
  SHAREPOINT_UPLOAD_MAP,
  type MirrorRoute,
  type SharepointMirrorArea,
} from '@/data/sharepoint-upload-map';
import { cleanName } from './proof-path';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The Indian financial year (April to March) of a date, as "FY 2026-27". */
export function financialYearFolder(date: Date): string {
  const year = date.getUTCFullYear();
  const start = date.getUTCMonth() >= 3 ? year : year - 1;
  return `FY ${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** The month folder, as "2026-12 Dec", so the folders sort in time order. */
export function monthFolder(date: Date): string {
  const month = date.getUTCMonth();
  return `${date.getUTCFullYear()}-${String(month + 1).padStart(2, '0')} ${MONTHS[month]}`;
}

/** Lower case, letters and digits only, for comparing folder names. */
const squash = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Lower case words, for matching a whole word such as "DT" without matching "Audit". */
const words = (name: string) => ` ${name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

/**
 * The part of a service folder's name after the client's name: "Anschem - VCFO" gives "VCFO",
 * "Acumatica_ROC" gives "ROC". A name with neither separator is read whole.
 */
export function serviceSuffix(folderName: string): string {
  const dash = folderName.lastIndexOf(' - ');
  if (dash >= 0) return folderName.slice(dash + 3);
  const underscore = folderName.indexOf('_');
  if (underscore >= 0) return folderName.slice(underscore + 1);
  return folderName;
}

/** The services a route looks for, with a filing form's own service first when the form says one. */
export function servicesFor(area: SharepointMirrorArea, form?: string | null): readonly string[] {
  const route = SHAREPOINT_UPLOAD_MAP[area];
  if (area !== 'assist_filing' || !form) return route.services;
  const rule = FORM_SERVICE_RULES.find((r) => r.pattern.test(form));
  return rule ? rule.services : route.services;
}

/** The first folder whose service part holds one of the words, best word first; null for none. */
export function pickServiceFolder<F extends { name: string }>(folders: readonly F[], services: readonly string[]): F | null {
  const candidates = folders.filter((f) => squash(f.name) !== squash(MIRROR_FALLBACK_FOLDER));
  for (const service of services) {
    const want = words(service);
    const hit = candidates.find((f) => words(serviceSuffix(f.name)).includes(want));
    if (hit) return hit;
  }
  return null;
}

/** The existing topic folder's own name when one matches the route, else the standard name. */
export function pickTopicFolder(folderNames: readonly string[], route: Pick<MirrorRoute, 'topic' | 'aliases'>): string {
  const wanted = [route.topic, ...(route.aliases ?? [])].map(squash);
  for (const want of wanted) {
    const hit = folderNames.find((name) => squash(name) === want);
    if (hit) return hit;
  }
  return route.topic;
}

export interface MirrorPathInput {
  area: SharepointMirrorArea;
  fileName: string;
  /** The service folder's name, or null when none matched (the fallback folder is used). */
  serviceFolder: string | null;
  /** The names of the folders inside the service folder (or the client folder for a route with no services). */
  topicSiblings: readonly string[];
  periodDate: Date;
  label?: string | null;
}

export interface MirrorPath {
  /** The folder part, for a person to read ("Anschem - VCFO/Client Uploads/FY 2026-27/2026-12 Dec"). */
  folder: string;
  /** The folder and the file, relative to the client folder, for the upload. */
  relative: string;
  /** True when no service folder matched and the file went to `VCFO Suite Uploads`. */
  fallback: boolean;
}

/** The full path under the client folder for one upload. */
export function mirrorPath(input: MirrorPathInput): MirrorPath {
  const route = SHAREPOINT_UPLOAD_MAP[input.area];
  // Names of folders that are already there are kept exactly; only names this code makes are cleaned.
  const parts: string[] = [];
  const direct = route.services.length === 0;
  const fallback = !direct && !input.serviceFolder;
  if (fallback) {
    parts.push(MIRROR_FALLBACK_FOLDER, route.fallback);
  } else {
    if (input.serviceFolder) parts.push(input.serviceFolder);
    parts.push(pickTopicFolder(input.topicSiblings, route));
  }
  if (route.period === 'fy' || route.period === 'fy_month') parts.push(financialYearFolder(input.periodDate));
  if (route.period === 'fy_month') parts.push(monthFolder(input.periodDate));
  if (input.label?.trim()) parts.push(cleanName(input.label, 'Documents'));
  const folder = parts.join('/');
  return { folder, relative: `${folder}/${cleanName(input.fileName, 'document')}`, fallback };
}
