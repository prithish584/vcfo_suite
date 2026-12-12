/**
 * Every send-back or reject carries a short reason (BUG-02): the person who gets the step back
 * must know what to change. One rule for the step review (Reject / Send back), the board
 * resolution's send-back and a declined client-fill request; the routes and the dialogs read it
 * from here.
 */

/** The answer when a send-back or reject comes without a reason. */
export const SEND_BACK_REASON_REQUIRED = 'Add a short reason so they know what to change.';

/** The trimmed reason, or null when there is none. */
export function sendBackReason(note: string | null | undefined): string | null {
  const reason = (note ?? '').trim();
  return reason ? reason : null;
}
