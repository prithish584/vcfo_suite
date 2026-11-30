/**
 * MIS STAFF ROLES — who may open the MIS area at all (docs/specs/mis/PLAN.md, section 3).
 *
 * A role in this list only gets past the door. Which book a person may read and edit is decided in
 * `src/db/repositories/mis/shared.ts`: firm-wide admins see every book, a book's own manager sees
 * that book, and so does anyone named in `mis_book_editors`. A project lead (`intern`) is in the
 * list so that a lead can be added to a book as an editor. Clients, partners and developers never
 * see MIS in this build.
 */
export const MIS_STAFF_ROLES = ['super_admin', 'admin', 'manager', 'intern'] as const;

const SET = new Set<string>(MIS_STAFF_ROLES);

export function isMisStaffRole(role: string | null | undefined): boolean {
  return Boolean(role) && SET.has(role as string);
}
