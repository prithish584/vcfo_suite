import { holdsBox, type AccessHolder } from './effective';

/**
 * The "Client credentials" box (Farhath, 14 Dec 2026: the admin picks which staff see client
 * passwords). It guards the secret values of the credentials workbook for staff: saved portal
 * passwords, the PAN and TAN, and the directors' KYC.
 *  - View: the secret values show in clear. Without it they stay masked, and a staff person has no
 *    OTP to unlock them (the OTP is for clients).
 *  - Edit: change anything in the workbook, add or remove rows, save a registration's portal login.
 * Clients never use this box: their access is the manager-approved OTP. Every staff profile ticks
 * both actions by default, so day one is the same as before.
 */
export const CREDENTIALS_VIEW = 'credentials.view';
export const CREDENTIALS_EDIT = 'credentials.edit';

/** True when this staff person sees saved secret values in clear. */
export function seesCredentials(holder: AccessHolder | null | undefined): boolean {
  return holdsBox(holder, CREDENTIALS_VIEW);
}

/** True when this staff person may change the credentials workbook. */
export function editsCredentials(holder: AccessHolder | null | undefined): boolean {
  return holdsBox(holder, CREDENTIALS_EDIT);
}
