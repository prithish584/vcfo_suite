import { ACCESS_MODULES, accessKey, type AccessAction, type AccessModule, type ApiMethods } from './catalog';

/**
 * Which module a page or an API request belongs to, read from the catalog. A path that belongs to
 * no module is "core": every staff person may reach it, and the existing role guards and
 * repository scopes still apply.
 */

/** The staff shells' URL segments; the client portal and the developer console are not staff. */
const STAFF_BASES = new Set(['super', 'admin', 'manager', 'lead']);

const PAGE_MODULE = new Map<string, string>();
for (const m of ACCESS_MODULES) for (const seg of m.pages ?? []) PAGE_MODULE.set(seg, m.id);

/**
 * The module of a staff page, for example `/app/lead/mis` -> `mis`, or null for a core page, a
 * client portal page or anything outside `/app`. The super admin's `/app/super/practice/<x>`
 * pages count as `<x>`.
 */
export function moduleForAppPath(pathname: string): string | null {
  const parts = pathname.split('?')[0].split('/').filter(Boolean);
  if (parts[0] !== 'app' || !STAFF_BASES.has(parts[1] ?? '')) return null;
  let seg = parts[2];
  if (parts[1] === 'super' && seg === 'practice') seg = parts[3];
  return seg ? (PAGE_MODULE.get(seg) ?? null) : null;
}

function methodMatches(rule: ApiMethods | undefined, method: string): boolean {
  const m = method.toUpperCase();
  const read = m === 'GET' || m === 'HEAD';
  switch (rule ?? 'any') {
    case 'any':
      return true;
    case 'read':
      return read;
    case 'write':
      return m === 'POST' || m === 'PUT' || m === 'PATCH';
    case 'delete':
      return m === 'DELETE';
    case 'nonread':
      return !read && m !== 'OPTIONS';
  }
}

function autoAction(mod: AccessModule, method: string): AccessAction {
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD') return 'view';
  if (m === 'DELETE' && mod.actions.delete) return 'delete';
  return 'edit';
}

/**
 * Every API rule with its module, the longest pattern first. A longer pattern is the narrower one
 * (MIS salaries before all of MIS), so the most specific rule wins whatever the catalog order.
 */
const API_RULES = ACCESS_MODULES.flatMap((mod) => (mod.api ?? []).map((rule) => ({ mod, rule }))).sort(
  (a, b) => b.rule.pattern.source.length - a.rule.pattern.source.length,
);

/**
 * The key an API request needs, or null when the request is core. An action the module does not
 * have falls back to the module's view key, so a rule never asks for a key nobody can be given.
 */
export function keyForApiRequest(pathname: string, method: string): string | null {
  const path = pathname.split('?')[0].replace(/\/+$/, '') || '/';
  for (const { mod, rule } of API_RULES) {
    if (!rule.pattern.test(path) || !methodMatches(rule.methods, method)) continue;
    const wanted = !rule.action || rule.action === 'auto' ? autoAction(mod, method) : rule.action;
    const action: AccessAction = mod.actions[wanted] ? wanted : mod.actions.view ? 'view' : wanted;
    return accessKey(mod.id, action);
  }
  return null;
}
