/**
 * The FAQ at #faq. The page renders it and the home page's FAQPage structured data reads it, so the
 * two can never say different things.
 */
export const LANDING_FAQ: { q: string; a: string }[] = [
  { q: "Who is VCFO Suite for?", a: "Firms that incorporate and keep companies compliant in India, and their clients: Indian founders, and foreign parents setting up a subsidiary or a global capability centre. The firm, the Indian team and the parent entity all log in to the same record." },
  { q: "Is it only for SBC?", a: "No. SBC built it and runs its engagements on it. Another firm gets its own workspace, with its own people, clients and calendar." },
  { q: "What does the client actually do in the portal?", a: "Answer the questionnaire, upload the documents each step asks for, approve board resolutions, sign with a DSC, and watch the timeline. Questions go to Ask VCFO or to the people named on the engagement." },
  { q: "Which filings does the calendar cover?", a: "All eight heads, as they apply to the company: GST, Income tax, MCA, FEMA, labour laws, STPI and SEZ, RERA and transfer pricing, for the financial year, generated from the certificate date and the registrations the company holds. Each one carries its statutory due date." },
  { q: "How are we reminded?", a: "Every due date emails the owner of the step. With consent, a WhatsApp reminder goes out as well. The email is always the record; WhatsApp never replaces it." },
  { q: "Where is our data hosted, and who can see it?", a: "On AWS in the Mumbai region, with encrypted storage. Access is scoped by role, so a client sees only their own companies and the firm's people assigned to them." },
];
