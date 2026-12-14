import type { PendingCall } from './turn';

/**
 * THE PERSON'S STEPS. On every portal a person signs in, types the captcha and the OTP, does the
 * Aadhaar authentication, signs with DSC or EVC, pays and presses the final Submit (MASTER-PLAN
 * section 13). The agent fills; it never does these. Pure.
 *
 * Two places a step shows up:
 *  - the agent stops its turn and says so in its reply ("type the captcha in the live browser");
 *  - the agent asks permission for a tool call that would do it (a click on Submit or Pay).
 * A call that would do one of these steps is never allowed from VCFO Suite, even with a yes: the
 * person does it in the live browser. Any other call the agent asks about is the person's yes or no.
 */

export const PERSON_GATES = ['login', 'captcha', 'otp', 'aadhaar', 'dsc_evc', 'payment', 'submit'] as const;
export type PersonGate = (typeof PERSON_GATES)[number];

export const PERSON_GATE_LABEL: Record<PersonGate, string> = {
  login: 'Sign in to the portal',
  captcha: 'Type the captcha',
  otp: 'Type the OTP',
  aadhaar: 'Do the Aadhaar authentication',
  dsc_evc: 'Sign with DSC or EVC',
  payment: 'Pay',
  submit: 'Press the final Submit',
};

/** Every person's step: no call from VCFO Suite may do one, even with a yes (MASTER-PLAN section 13). */
export const NEVER_ALLOWED: ReadonlySet<PersonGate> = new Set(PERSON_GATES);

export const PERSON_STEP_DENY_MESSAGE =
  'A person does this step themselves in the live browser. Do not click it. Stop, say in one line what is ready for them, and wait for their message.';

// Order matters: the first match wins. Submit and payment come first, so "Submit with EVC" reads as a
// submit, never as a signature only.
const RULES: Array<{ gate: PersonGate; re: RegExp }> = [
  { gate: 'payment', re: /\b(pay(ment)?|challan|net ?banking|make payment|pay now|debit)\b/i },
  { gate: 'submit', re: /\b(final submit|submit|file (the )?return|proceed to file)\b/i },
  { gate: 'aadhaar', re: /\baadhaa?r\b/i },
  { gate: 'dsc_evc', re: /\b(dsc|digital signature|evc|e-?sign|sign with)\b/i },
  { gate: 'otp', re: /\b(otp|one[- ]time (password|code))\b/i },
  { gate: 'captcha', re: /\bcaptcha\b/i },
  { gate: 'login', re: /\b(log ?in|sign ?in|password)\b/i },
];

/** The person's step a text names, or null. */
export function gateOfText(text: string): PersonGate | null {
  for (const r of RULES) if (r.re.test(text)) return r.gate;
  return null;
}

/** The person's step a pending tool call would do, read from its name and input, or null. */
export function gateOfCall(call: Pick<PendingCall, 'tool' | 'input'>): PersonGate | null {
  return gateOfText(`${call.tool} ${call.input}`);
}

/** May VCFO Suite send "allow" for this call? Never for a person's step. */
export function mayAllow(call: Pick<PendingCall, 'tool' | 'input'>): boolean {
  const gate = gateOfCall(call);
  return gate === null || !NEVER_ALLOWED.has(gate);
}

const YOUR_TURN = /\b(your turn|please (type|enter|complete|sign|pay|press|submit|log ?in)|waiting for (you|the person|a person)|over to you|when you('| ha)ve done)\b/i;

/**
 * When the agent ended its turn, is it waiting for the person? It is when the reply hands over in
 * words ("your turn", "please type …") and names a step. The step is null when the hand-over names
 * none, so the card says "The agent is waiting for you" and shows the reply.
 */
export function waitingForPerson(reply: string): { waiting: boolean; gate: PersonGate | null } {
  const tail = reply.slice(-1_200);
  if (!YOUR_TURN.test(tail)) return { waiting: false, gate: null };
  return { waiting: true, gate: gateOfText(tail) };
}
