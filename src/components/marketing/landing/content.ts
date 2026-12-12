// Copy for the public landing page, ported from the prototype (design/spectrum, src/screens/public/content.ts).
// The landing markup is word for word the old v6 landing (reference/vcfo-suite-v6.html), except "nudge" (K-17).
// Everything here is marketing copy, not client data.

/** The real routes behind the landing's links: the Auth.js sign-in page and the contact page (book a demo). */
export const SIGN_IN_HREF = "/login";

export const SWAP_WORDS = ["compliance", "incorporation", "registration"];

/** Board C2: the comparison under "Every step has an owner, a date and a proof". */
export type Mark = "yes" | "no" | "part";
export const COMPARE_COLS = ["VCFO Suite", "Generic task tool", "Spreadsheets and email"] as const;
export const COMPARE: { label: string; vcfo: Mark; tool: Mark; sheet: Mark }[] = [
  { label: "Every incorporation step tracked, from name to certificate", vcfo: "yes", tool: "part", sheet: "no" },
  { label: "The client sees what waits on them, live", vcfo: "yes", tool: "no", sheet: "no" },
  { label: "MCA, GST, Income tax, Payroll, FEMA and Labour on one calendar", vcfo: "yes", tool: "no", sheet: "no" },
  { label: "Late filings flagged before the fees build up", vcfo: "yes", tool: "part", sheet: "no" },
  { label: "Each step has an owner, a date and a proof", vcfo: "yes", tool: "part", sheet: "no" },
  { label: "Firm and client read one record, with the same words", vcfo: "yes", tool: "no", sheet: "no" },
];

/** Quick answers for the fixed Ask VCFO panel. `sec` is the section the "Show me" button scrolls to. */
/** `href` is the real portal screen an answer is about ("Open the screen", shown in demo mode only). */
export const GUIDE: { q: string; a: string; sec: string; href?: string; sales?: boolean }[] = [
  { q: "What does VCFO Suite cover?", a: "Four stages, then the yearly calendar: name and papers, incorporation, the first 45 days and registrations, then every statutory filing after. Each step carries an owner, a due date and the document that proves it.", sec: "journey", href: "/app/client/overview" },
  { q: "How does incorporation work?", a: "The client answers one questionnaire, the firm drafts and files, and MCA approves. The board resolution, MOA, AOA, DIR-2 and INC-9 are generated from the answers, not retyped.", sec: "incorporate", href: "/app/client/incorporation" },
  { q: "What happens after the certificate?", a: "Eleven steps start the day the certificate arrives. The law allows up to 180 days for some of them; the firm closes all eleven in about 45: the bank account by day 7, the first board meeting and ADT-1 by day 15, share certificates by day 30, and FC-GPR and INC-20A by day 45. The portal still counts every statutory deadline.", sec: "after", href: "/app/client/incorporation" },
  { q: "Which registrations does it track?", a: "Twenty-four registrations and reportings across tax, labour, trade, RBI and intellectual property, plus the MCA filings that follow incorporation: thirty-two in all. Only the ones that apply to the company are switched on.", sec: "register", href: "/app/client/registrations" },
  { q: "What does the compliance calendar look like?", a: "Every statutory date of the financial year by regulator, each with a status word and a reminder before it is due. Email is the record; WhatsApp is the reminder.", sec: "comply", href: "/app/client/compliances" },
  { q: "What does my client see?", a: "What is waiting on them, what the firm holds, and when the certificate is expected. They upload, approve and ask from one screen instead of an email thread.", sec: "record", href: "/app/client/overview" },
  { q: "What does the project lead see?", a: "Today's action queue across every company they run, this week's statutory filings, and who each step is waiting on.", sec: "record", href: "/app/lead/today" },
  { q: "What does the manager see?", a: "Every task the team owns, filtered by project lead, company or status, and each lead's workload by area. A to-do goes to a project lead in one click.", sec: "record", href: "/app/manager/dashboard" },
  { q: "What does the admin see?", a: "Every client with its stage, manager, who it is pending with and the next date; each manager's load and on-time rate; and where work is stuck. The admin assigns whole clients to managers.", sec: "record", href: "/app/admin/dashboard" },
  { q: "What does the super admin see?", a: "The whole firm on one screen: every client, what each admin and manager is doing, incorporations, registrations and filings side by side, risks, team load, growth, and a monthly partner report.", sec: "record", href: "/app/super/dashboard" },
  { q: "Where is the data hosted?", a: "On AWS in the Mumbai region, with encrypted storage. Access is scoped by role, so a client sees only their own companies.", sec: "trust" },
  { q: "Is it only for SBC?", a: "No. SBC built it and runs its own engagements on it. Your firm gets its own workspace with its own people, clients and calendar.", sec: "faq", sales: true },
];

export const GUIDE_HELLO = "Hello. Ask me what VCFO Suite does, or pick a question below. Every answer can show you where it sits on this page.";
