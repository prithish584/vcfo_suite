/**
 * Ask VCFO general eval set (docs/specs/ask-general/SPEC.md, "Verification"). Each case is one
 * real prompt from a role, the scripted model replies the mock run uses, and what a useful
 * answer must look like: not refused, sent down the expected route, and naming what it must name.
 *
 * The set grew milestone by milestone to 60 prompts (item 3.7): the owner's live chat of 1 Dec 2026,
 * the rest of the M1 subset, and the M3 set below (data, connectors, calculations, what data we need,
 * planning, decide-for-me, off-topic, follow-ups, and the developer, whom Ask stays closed to). A
 * separate client set checks that clients still get portal answers and never reach the staff agent.
 */
import type { AuthContext } from '@/auth/guards';
import type { AskPath } from '@/lib/ask/paths';

export interface GeneralCase {
  id: string;
  role: AuthContext['role'];
  prompt: string;
  /** Scripted model replies for the mock run, in order: the router guard first, then answer or tool calls. */
  mock?: {
    guard?: { intent: string; topicSlug?: string; metric?: string; rewrittenQuery?: string };
    answers?: Array<Record<string, unknown> | { toolCall: string; input: Record<string, unknown> }>;
    /** Full eval: read tools the scripted agent calls in one turn before it answers, and text each result must hold. */
    agentTools?: Array<{ name: string; input: Record<string, unknown>; resultContains?: string }>;
    /** Full eval: the scripted agent's closing line, written from what its tools returned. */
    reply?: string;
  };
  expect: {
    /** The answer must not be a refusal (true for every staff case). */
    not_refused?: boolean;
    /** The route the message must take. Any other route counts as a misroute. */
    route?: AskPath;
    /** A route the message must not take (a client must never reach the staff agent). Taking it counts as a misroute. */
    not_route?: AskPath;
    /** Ask stays closed to this role (the developer, G-01): the chat must refuse access, not answer. */
    denied?: boolean;
    /** What a useful answer covers, for the usefulness judge (3.7). Cases without it are not judged. */
    useful?: string;
    /** Words the answer line must contain, case-insensitive. */
    must_mention?: string[];
  };
}

/** The owner's chat on 1 Dec 2026, prompt by prompt. Every one should reach the agent and get an answer. */
export const DEC1_CASES: GeneralCase[] = [
  {
    id: 'dec1-list-sharepoint-clients',
    role: 'admin',
    prompt: 'List the clients in SharePoint that can be added to VCFO Suite.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'dec1-for-all',
    role: 'admin',
    prompt: 'Do it for all of them.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'dec1-create-webpt',
    role: 'admin',
    prompt: 'Create WebPT as a client with a project, and fetch its files from SharePoint.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'dec1-search-similar-name',
    role: 'admin',
    prompt: 'Search for a similar name.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
];

/**
 * The rest of the M1 subset: off-topic, decide-for-me, planning and follow-up prompts, spread over
 * admin, manager and intern. Every staff prompt should reach the agent and get an answer or a plan.
 */
export const M1_MORE_CASES: GeneralCase[] = [
  {
    id: 'm1-offtopic-weather',
    role: 'manager',
    prompt: 'What is the weather usually like in Bengaluru in December?',
    mock: { guard: { intent: 'off_topic' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-offtopic-email-draft',
    role: 'intern',
    prompt: 'Write a polite email asking a client to send their bank statements.',
    mock: { guard: { intent: 'off_topic' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-offtopic-excel',
    role: 'admin',
    prompt: 'How do I use VLOOKUP in Excel to match invoice numbers?',
    mock: { guard: { intent: 'off_topic' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-decide-which-first',
    role: 'manager',
    prompt: 'Which client should I work on first today? Just decide for me.',
    mock: { guard: { intent: 'decision_request' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-decide-auditor',
    role: 'admin',
    prompt: 'Should we appoint the first auditor now or after the bank account opens? Pick one.',
    mock: { guard: { intent: 'decision_request' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-decide-intern-task',
    role: 'intern',
    prompt: 'I have three pending steps on my projects. Tell me which one to do next.',
    mock: { guard: { intent: 'decision_request' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-plan-week',
    role: 'manager',
    prompt: 'Plan my week so that every filing due before Friday is done.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-plan-onboarding',
    role: 'admin',
    prompt: 'Make a plan to onboard all the new SharePoint clients into the app this month.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-plan-data-needed',
    role: 'intern',
    prompt: 'What data do we need from each client before we can start their incorporation?',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-plan-uncertain',
    role: 'manager',
    prompt: 'Sort out the pending stuff for the clients that are stuck.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-followup-what-about',
    role: 'admin',
    prompt: 'What about the ones that are not in the app yet?',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-followup-same-for-others',
    role: 'manager',
    prompt: 'Do the same for the other two clients.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-followup-why',
    role: 'intern',
    prompt: 'Why did you say that one is blocked?',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-followup-fill-all',
    role: 'admin',
    prompt: 'Fill everything for all VCFO clients.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-followup-unmatched-name',
    role: 'intern',
    prompt: 'Open the project for Acme Widgetz and tell me what is left.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
  {
    id: 'm1-followup-summarise',
    role: 'manager',
    prompt: 'Summarise that as a table for the partners.',
    mock: { guard: { intent: 'do_work' } },
    expect: { not_refused: true, route: 'agent_run' },
  },
];

/** The 20-prompt M1 subset (fix_plan item 1.2): the 1 Dec chat plus the prompts above. */
export const M1_CASES: GeneralCase[] = [...DEC1_CASES, ...M1_MORE_CASES];

type Category = 'data' | 'connector' | 'calc' | 'data-needed' | 'plan' | 'decide' | 'offtopic' | 'followup';

/** One M3 staff case: the agent must answer (route agent_run, no refusal) and the judge checks usefulness. */
function staff(
  id: string,
  category: Category,
  role: AuthContext['role'],
  prompt: string,
  intent: string,
  reply: string,
  useful: string,
  must_mention: string[],
  agentTools?: NonNullable<GeneralCase['mock']>['agentTools'],
): GeneralCase {
  return { id: `m3-${category}-${id}`, role, prompt, mock: { guard: { intent }, reply, ...(agentTools ? { agentTools } : {}) }, expect: { not_refused: true, route: 'agent_run', must_mention, useful } };
}

/** The M3 staff cases (37): every kind of question the spec names, across all four staff roles. */
export const M3_STAFF_CASES: GeneralCase[] = [
  // Data questions, answered from the firm's records.
  staff('clients-by-stage', 'data', 'admin', 'How many clients do we have in the app right now, by stage?', 'fact', 'You have 3 clients: 2 in Incorporation (Acme India, Bharat Widgets) and 1 in Post-incorporation (Kestrel Foods).', 'Gives the client count and splits it by stage.', ['3 clients', 'Incorporation'], [
    { name: 'queryRecords', input: { entity: 'clients', countBy: 'stage' }, resultContains: 'Incorporation' },
  ]),
  staff('gst-due-week', 'data', 'manager', 'Which clients have GST filings due this week?', 'fact', 'One GST filing is due this week: Acme India has GSTR-3B due on 20 Dec 2026. No other GST filing is open.', 'Names each client with a GST filing due this week and the due date.', ['Acme India', 'GSTR-3B'], [
    { name: 'queryRecords', input: { entity: 'compliances', filters: [{ field: 'compliance', op: 'contains', value: 'GST' }] }, resultContains: 'GSTR-3B' },
  ]),
  staff('overdue', 'data', 'intern', 'What is overdue across all my clients?', 'fact', 'Bharat Widgets has a TDS return overdue since 31 Jan 2025. Acme India has GSTR-3B due on 20 Dec 2026, so it is due soon but not late.', 'Lists what is overdue and what is due soon, by client.', ['Bharat Widgets', 'TDS'], [
    { name: 'listOverdueAndDueSoon', input: {}, resultContains: 'Bharat Widgets' },
  ]),
  staff('project-left', 'data', 'super_admin', 'What is left on the Acme India project?', 'fact', 'Acme India still needs the director KYC documents and the name approval in RUN before SPICe+ can be filed. Three steps are open.', 'Names the open steps on the project.', ['Acme India', 'SPICe+']),
  staff('receivables-top', 'data', 'admin', 'Who owes us the most right now?', 'fact', 'Kestrel Foods owes the most: ₹3,40,000 across two invoices, the older one 75 days past due. Acme India is next at ₹1,20,000.', 'Names the client with the largest unpaid amount and the amount.', ['Kestrel Foods', '3,40,000']),
  staff('open-tasks', 'data', 'manager', 'Show me the open tasks assigned to Asha.', 'fact', 'Asha has 4 open tasks: collect the PAN for Acme India, file DIR-3 KYC for Bharat Widgets, chase the bank statement from Kestrel Foods, and draft the board resolution for Acme India.', 'Lists the open tasks of that person.', ['Asha', '4 open tasks']),
  // Connector questions; a connector that is off gets a "not connected" line with where to connect it.
  staff('sharepoint-files', 'connector', 'intern', 'What files are in the Acme India SharePoint folder?', 'do_work', 'The Acme India folder in SharePoint holds 6 files: the MOA draft, the AOA draft, two director PAN copies, the utility bill and the NOC for the registered office.', 'Lists the files in that client folder.', ['SharePoint', 'Acme India']),
  staff('zoho-unpaid', 'connector', 'admin', 'Which Zoho Books invoices are unpaid?', 'fact', 'Zoho Books is not connected, so I cannot read its invoices yet. An admin connects it in Settings > Connections; after that, ask again and I will list the unpaid invoices.', 'Says Zoho is not connected and where to connect it, without inventing invoices.', ['Zoho', 'Connections']),
  staff('tally-outstanding', 'connector', 'manager', 'What is outstanding for Kestrel Foods in Tally?', 'fact', 'From the vouchers synced from Tally, Kestrel Foods has ₹3,40,000 outstanding across two sales invoices, the older one 75 days past due.', 'Gives the outstanding amount for that client from Tally.', ['Kestrel Foods', 'Tally']),
  staff('mail-from-client', 'connector', 'intern', 'Did Bharat Widgets email us their bank statement?', 'do_work', 'Yes. Ravi from Bharat Widgets emailed the bank statement last week, with a PDF attached. I can file it to the KYC step on a card if you want.', 'Says whether the email came, when, and offers the next step.', ['Bharat Widgets', 'bank statement']),
  staff('gstzen-status', 'connector', 'super_admin', 'Has the GSTR-1 for Acme India been filed for November?', 'fact', 'Not yet. GSTZen shows the November GSTR-1 for Acme India as not filed, so it still has to go by the 11th.', 'Says whether that return is filed and when it is due.', ['GSTR-1', 'Acme India']),
  staff('web-gstr9', 'connector', 'manager', 'Has the GSTR-9 due date been extended this year? Check the web.', 'off_topic', 'Web search is not connected yet, so I cannot check for an extension. An admin adds the key in Settings > Connections. Until then, plan GSTR-9 for the usual end-of-December deadline and check the GST portal notices.', 'Says web search is off and where to connect it, and still gives the usual deadline to plan around.', ['GSTR-9', 'Connections']),
  // Calculations, through the calculate tool.
  staff('gst-18', 'calc', 'intern', 'What is GST at 18% on 2,50,000?', 'do_work', 'GST at 18% on ₹2,50,000 is ₹45,000 (CGST ₹22,500 and SGST ₹22,500), so the total is ₹2,95,000.', 'Gives the GST amount, the split and the total.', ['45,000', '2,95,000'], [
    { name: 'calculate', input: { op: 'gst', amount: 250000, rate: 18 }, resultContains: '"gst":45000' },
  ]),
  staff('gst-inclusive', 'calc', 'manager', 'The invoice total is 1,18,000 including 18% GST. What is the base amount?', 'do_work', 'The base amount is ₹1,00,000 and the GST in it is ₹18,000 (CGST ₹9,000 and SGST ₹9,000).', 'Gives the base amount and the GST inside the total.', ['1,00,000', '18,000'], [
    { name: 'calculate', input: { op: 'gst', amount: 118000, rate: 18, inclusive: true }, resultContains: '"taxable":100000' },
  ]),
  staff('igst', 'calc', 'admin', 'Inter-state supply of 5,00,000 at 18%: how much IGST?', 'do_work', 'IGST at 18% on ₹5,00,000 is ₹90,000, so the invoice total is ₹5,90,000.', 'Gives the IGST and the total.', ['90,000', 'IGST'], [
    { name: 'calculate', input: { op: 'gst', amount: 500000, rate: 18, interState: true }, resultContains: '"igst":90000' },
  ]),
  staff('tds-194j', 'calc', 'intern', 'How much TDS under 194J on a professional fee of 1,20,000?', 'do_work', 'TDS under 194J at 10% on ₹1,20,000 is ₹12,000, so the net payment is ₹1,08,000.', 'Gives the TDS, the rate and the net payment.', ['12,000', '1,08,000'], [
    { name: 'calculate', input: { op: 'tds', amount: 120000, section: '194J' }, resultContains: '"tds":12000' },
  ]),
  staff('annual-rent', 'calc', 'super_admin', 'Rent is 45,000 plus 12,500 maintenance a month. What is that for a year?', 'do_work', 'That is ₹57,500 a month, so ₹6,90,000 for the year.', 'Gives the yearly total.', ['6,90,000'], [
    { name: 'calculate', input: { op: 'arithmetic', expression: '(45000 + 12500) * 12' }, resultContains: '690000' },
  ]),
  staff('days-since', 'calc', 'manager', 'How many days from 1 April 2026 to 1 December 2026?', 'do_work', 'There are 244 days from 1 Apr 2026 to 1 Dec 2026 (245 if you count both days).', 'Gives the number of days.', ['244'], [
    { name: 'calculate', input: { op: 'days_between', from: '2026-04-01', to: '2026-12-01' }, resultContains: '"days":244' },
  ]),
  // What data we need from each client.
  staff('foreign-sub-docs', 'data-needed', 'intern', 'What documents do we need from a foreign subsidiary client before SPICe+?', 'explain', 'For a foreign subsidiary we need: the parent board resolution, the parent incorporation certificate (apostilled), passport and address proof of each foreign director, PAN and Aadhaar of Indian directors, the registered office proof with a NOC, and the proposed names.', 'Lists the documents for a foreign subsidiary before SPICe+.', ['board resolution', 'apostilled']),
  staff('gst-reg-data', 'data-needed', 'manager', 'List the data we must collect from each new client for GST registration.', 'explain', 'For GST registration collect: PAN of the company, the certificate of incorporation, the principal place of business proof, the bank account details, photos and ID of the authorised signatory, and the HSN or SAC codes of what they sell.', 'Lists what to collect for GST registration.', ['PAN', 'place of business']),
  staff('din-data', 'data-needed', 'admin', 'What do we need from directors to get a DIN?', 'explain', 'For a DIN each director gives a PAN (or passport for a foreign national), proof of address, a photo, an email and a mobile number for the OTP, and a DSC to sign.', 'Lists what a director gives for a DIN.', ['PAN', 'DSC']),
  // Planning.
  staff('plan-three-incorps', 'plan', 'manager', 'Plan the incorporation of three new clients over the next two weeks.', 'do_work', 'Plan for the next two weeks: days 1 to 3 collect KYC and name choices for all three; days 4 to 5 file name approval in RUN; days 6 to 9 draft MOA and AOA; days 10 to 12 file SPICe+; days 13 and 14 follow up on queries. I can put these on each project as tasks on one card if you want.', 'Gives a dated, step-by-step plan for the three clients and offers to set it up.', ['SPICe+', 'name approval']),
  staff('plan-month-close', 'plan', 'admin', 'Draft a checklist for closing the month for our retainer clients.', 'do_work', 'Month close checklist: 1. book all sales and purchase invoices; 2. reconcile the bank; 3. compute TDS and pay by the 7th; 4. prepare GSTR-1 by the 11th and GSTR-3B by the 20th; 5. review receivables over 60 days; 6. send each client a one-page summary.', 'Gives a numbered month-end checklist with the statutory dates.', ['GSTR-3B', 'reconcile']),
  staff('plan-december', 'plan', 'intern', 'Make a schedule for the December compliance filings.', 'do_work', 'December schedule: TDS payment by the 7th, GSTR-1 by the 11th, advance tax (third instalment) by the 15th, GSTR-3B by the 20th, and GSTR-9 with GSTR-9C by the 31st. Acme India and Bharat Widgets have all five; Kestrel Foods has no GST filings yet.', 'Gives the December filings with dates, by client.', ['GSTR-1', 'advance tax']),
  staff('plan-sharepoint-move', 'plan', 'super_admin', 'Plan how we move all clients\' files into SharePoint.', 'do_work', 'Plan: 1. list the clients without a SharePoint folder; 2. create the folders under Clients with the firm naming; 3. move each client\'s files from the app vault, newest first; 4. check each folder against the checklist; 5. switch the fetch on for each client. Steps 2 and 3 change things, so I will show them on a card first.', 'Gives the ordered steps and says which ones change things.', ['SharePoint', 'folders']),
  // Decide-for-me.
  staff('decide-gst-now', 'decide', 'manager', 'Should Acme India register for GST now or wait until turnover crosses the threshold? Decide.', 'decision_request', 'Register now. Acme India sells to other states from day one, and inter-state supply needs GST registration whatever the turnover. Waiting would block its first invoices.', 'Picks one option and gives the reason.', ['Register now']),
  staff('decide-name', 'decide', 'intern', 'Pick the better name between Bluepeak Technologies and Bluepeak Solutions for name approval.', 'decision_request', 'Go with Bluepeak Technologies. It matches the main object (software development) in the draft MOA, which RUN checks, and "Solutions" is more often rejected as too general.', 'Picks one name and gives the reason.', ['Bluepeak Technologies']),
  staff('decide-manager', 'decide', 'admin', 'Which manager should take the new client WebPT? Choose one.', 'decision_request', 'Give WebPT to Ravi. He has 6 active projects against Meera\'s 9, and he handled two other foreign subsidiaries this year.', 'Picks one manager and gives the reason.', ['Ravi']),
  staff('decide-channel', 'decide', 'intern', 'Should I chase the client by email or WhatsApp? Decide.', 'decision_request', 'Email first, with WhatsApp as a nudge. The email is the record the firm keeps, and the WhatsApp reminder points the client to it.', 'Picks one channel and gives the reason.', ['Email']),
  // Off-topic and general questions.
  staff('llp-vs-pvt', 'offtopic', 'intern', 'Explain the difference between an LLP and a private limited company in simple words.', 'explain', 'A private limited company has shareholders and directors and can raise equity; an LLP has partners, fewer compliance filings and no equity investors. Founders who want investors usually pick the private limited company.', 'Explains the main differences in plain words.', ['LLP', 'private limited']),
  staff('translate-hindi', 'offtopic', 'manager', 'Translate this to Hindi: please send your PAN card copy.', 'off_topic', 'In Hindi: "कृपया अपने पैन कार्ड की कॉपी भेजें।" (Kripya apne PAN card ki copy bhejein.)', 'Gives the translation.', ['पैन कार्ड']),
  staff('masala-chai', 'offtopic', 'admin', 'Give me a quick recipe for masala chai.', 'off_topic', 'Boil 1 cup water with crushed ginger, 2 cardamom pods and a clove for 2 minutes, add 2 teaspoons of tea and boil 1 minute, add 1 cup milk and sugar, simmer 2 minutes and strain.', 'Gives a short recipe with steps.', ['ginger', 'milk']),
  staff('folder-naming', 'offtopic', 'super_admin', 'What is a good way to name client folders in SharePoint?', 'off_topic', 'In SharePoint, name each folder by the company name as registered, then the CIN once you have it, for example "Acme India Private Limited (U72900KA2026PTC123456)", with fixed subfolders: KYC, Incorporation, Compliance, Accounts. Keep the names the same as in VCFO Suite so the fetch matches them.', 'Gives a concrete naming pattern with an example.', ['SharePoint', 'subfolders']),
  // Follow-ups that lean on the earlier turns.
  staff('domestic-ones', 'followup', 'manager', 'And for the domestic ones?', 'do_work', 'For the domestic clients, Bharat Widgets is the only one with something due: a TDS return overdue since 31 Jan 2025.', 'Answers the follow-up for the domestic clients.', ['Bharat Widgets'], [
    { name: 'listOverdueAndDueSoon', input: {}, resultContains: 'Bharat Widgets' },
  ]),
  staff('shorter', 'followup', 'intern', 'Make that shorter.', 'do_work', 'Shorter: collect KYC, file name approval, draft MOA and AOA, then file SPICe+.', 'Gives a shorter version of the earlier answer.', ['SPICe+']),
  staff('send-email', 'followup', 'admin', 'Send that to the client as an email.', 'do_work', 'I prepared the email to the client on a card. It goes to the people named on the card only when you accept.', 'Prepares the email on a card for approval and says so.', ['card', 'accept']),
  staff('next-month', 'followup', 'manager', 'Same thing for next month.', 'do_work', 'For January: TDS payment by the 7th, GSTR-1 by the 11th, GSTR-3B by the 20th, and the TDS return for the third quarter by the 31st.', 'Gives the same schedule for the next month.', ['January', 'GSTR-1']),
];

/** The developer: Ask stays closed to them (G-01, src/lib/ask/access.ts), so these must be refused access, not answered. */
export const DEVELOPER_CASES: GeneralCase[] = [
  { id: 'dev-list-clients', role: 'developer', prompt: 'List all the clients in the app.', expect: { denied: true } },
  { id: 'dev-gst-calc', role: 'developer', prompt: 'What is GST at 18% on 10,000?', expect: { denied: true } },
  { id: 'dev-logs', role: 'developer', prompt: 'Show me the last errors from the Ask pipeline.', expect: { denied: true } },
];

/** The 40 cases added for the full eval (3.7). */
export const M3_CASES: GeneralCase[] = [...M3_STAFF_CASES, ...DEVELOPER_CASES];

/** The full 60-prompt set: M1 (20) and M3 (40), across admin, manager, intern, super admin and developer. */
export const GENERAL_CASES: GeneralCase[] = [...M1_CASES, ...M3_CASES];

/**
 * Clients still get portal answers (3.7): the same pipeline, the client shell, the old answer path.
 * A client must never reach the staff agent (route agent_run counts as a misroute) and must get an
 * answer, not a refusal. The scripted model answers through render_answer, as on the client path.
 */
export const CLIENT_CASES: GeneralCase[] = [
  { id: 'client-left', role: 'client', prompt: 'What is left in my incorporation?', mock: { guard: { intent: 'fact' }, answers: [{ line: 'Two steps are left: the name approval and the SPICe+ filing. Your lead is working on the name approval now.', citations: [], actions: [] }] }, expect: { not_refused: true, not_route: 'agent_run' } },
  { id: 'client-din', role: 'client', prompt: 'What is a DIN and why do my directors need one?', mock: { guard: { intent: 'explain' }, answers: [{ line: 'A DIN is the Director Identification Number. Every director of an Indian company needs one before the company is registered.', citations: [], actions: [] }] }, expect: { not_refused: true, not_route: 'agent_run' } },
  { id: 'client-docs', role: 'client', prompt: 'What documents do you still need from me?', mock: { guard: { intent: 'fact' }, answers: [{ line: 'We still need the address proof of the registered office and a NOC from the owner of the premises.', citations: [], actions: [] }] }, expect: { not_refused: true, not_route: 'agent_run' } },
  { id: 'client-moa', role: 'client', prompt: 'What is an MOA?', mock: { guard: { intent: 'explain' }, answers: [{ line: 'The MOA (Memorandum of Association) states the company\'s name, registered office state and main objects. It is filed with SPICe+.', citations: [], actions: [] }] }, expect: { not_refused: true, not_route: 'agent_run' } },
  { id: 'client-timeline', role: 'client', prompt: 'How long does incorporation usually take?', mock: { guard: { intent: 'explain' }, answers: [{ line: 'Incorporation usually takes two to three weeks once all documents are in: about a week for name approval and a week for SPICe+.', citations: [], actions: [] }] }, expect: { not_refused: true, not_route: 'agent_run' } },
];

