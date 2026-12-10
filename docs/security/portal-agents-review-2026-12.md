# Security review: card agents and the live portal browser (audit I-059)

Date: 10 Dec 2026. Read-only code review of `src/lib/card-agents/`, `src/lib/assist-agents/`,
`src/lib/live-browser/`, `services/live-browser/src/`, `extensions/vcfo-assist/src/` and
`infra/live-browser.tf`. The baseline is `docs/specs/live-portal-browser/DECISIONS.md`.
There is no separate "Console portal gateway" in this repository.

## Summary

The core controls hold. These include the HMAC between Suite and the broker, viewer tokens bound to
one session and one user, engagement scoping, the host allowlist at start, the Submit/Pay/OTP guards
and the profile deletion at the end of a session. There are no CRITICAL findings. There are 3 HIGH,
5 MEDIUM and 6 LOW findings.

## Findings

| ID | Severity | Where | Issue | Fix |
|---|---|---|---|---|
| LB-01 | HIGH | `src/jobs/live-browser-reaper.ts`, `infra/cron.tf`, `src/lib/card-agents/settings.ts:18`, `src/lib/live-browser/callback.ts` | The kill switch does not end open sessions in production. Only the Inngest reaper ends them, and Inngest crons do not run in production. Callback run operations do not check the kill switch. | Run the reaper from an EventBridge cron route. Stop open sessions when the kill switch turns on. Refuse callback run operations while the kill switch is on. |
| LB-02 | HIGH | `extensions/vcfo-assist/src/engine/runner.ts`, `engine/url.ts`, `services/live-browser/src/session.ts` | The portal host is checked once, at start. Each page check compares only the URL path. The live browser follows redirects and popups to any host. | Check the host on every step. Block or pause navigation to hosts outside the pack. Do not adopt popups on other hosts. |
| LB-03 | HIGH | `services/live-browser/src/approval.ts:24-35`, `src/lib/live-browser/start.ts:52`, `engine/values.ts` | `typeOnPortal` keys reach `__proto__`. Any staff user can delete `Object.prototype` methods in the broker and break every session on the node. | Accept only keys from the recipe. Refuse `__proto__`, `constructor` and `prototype` in path walks. |
| LB-04 | MEDIUM | `services/live-browser/src/session.ts:305-331`, `src/input.ts` | Watch viewers can send `CONFIRM_FILL`, `REFILL`, `SKIP_TEACH` and pause or resume. | Accept these only from the act viewer. Record who confirmed. |
| LB-05 | MEDIUM | `start.ts:50,121`, `approval.ts:39-53`, `contract.ts:103-106` | The G13 approval carries keys only, not the values shown. A value changed after "Before I fill" is filled without a confirm. A missing `approvedKeys` approves everything. | Send `{key, valueSha256}` and compare. Make `approvedKeys` required. |
| LB-06 | MEDIUM | `services/live-browser/src/inpage/entry.ts`, `playwright-portal.ts` | In the live browser the guards run in the page's main world, so page scripts can change their results. | Run the agent in an isolated world, or at least freeze `__vcfoLive`. |
| LB-07 | MEDIUM | `services/live-browser/src/config.ts:78`, `infra/live-browser.tf:321-327` | The Chromium sandbox is off and egress is open on all ports. A renderer exploit reaches the shared secret. | Fix LB-02 first. Limit egress to 443 on pack hosts. Plan a runtime that allows the sandbox. |
| LB-08 | MEDIUM | `services/live-browser/src/session.ts:54-56,525-526` | The browser profile, with portal cookies, is on disk and survives a crash. | Use an in-memory context or tmpfs. Remove leftover profiles at startup. |
| LB-09 | LOW | `start.ts:83-84` | A "coming" task with a recipe could be started through the API. | Refuse unless the level is `ready` or `practice`. |
| LB-10 | LOW | `live-browser-sessions.ts:190-201` | One session per login (G21) is keyed on a free-text label. | Normalise the label, or pick from a stored list. |
| LB-11 | LOW | `contract.ts:60-72` | Signed bodies have no nonce, so replay is possible within 5 minutes. | Add a nonce and a short seen-set. |
| LB-12 | LOW | `broker-client.ts:64-66`, `server.ts` | The viewer token is in the URL and is not single-use. | Make it single-use, or send it as the first WebSocket message. |
| LB-13 | LOW | `audit.ts:94-106` | The audit fails open. Viewer joins and confirms are not audited. | Audit joins and confirms with the user id. Alert on write failures. |
| LB-14 | LOW | `engine/live.ts:10-18`, `wxt.config.ts` | Any port on `127.0.0.1` or `localhost` counts as a mock host. | Pin the mock port. |

Needs check: whether `audit_events` is append-only, and whether any other path runs the reaper in production.

## Status of the findings (10 Dec 2026)

LB-01 to LB-03 were fixed in PR #114. LB-04 to LB-13 are fixed on branch `fix/portal-agents-medium`.
No database migration was needed. Deploy Suite and the broker together: the signature format
changed (LB-11), so an old broker and a new Suite refuse each other's requests.

| ID | Status | What changed |
|---|---|---|
| LB-01 | Fixed (#114) | See PR #114. |
| LB-02 | Fixed (#114) | See PR #114. |
| LB-03 | Fixed (#114) | See PR #114. |
| LB-04 | Fixed | The broker drops pause, resume, Fill page, Fill again, Try again and Skip from a watch viewer. Each control from the act viewer is reported to Suite with the user id. Suite's own pause and resume (the chat) open an act socket, after the same owner check as the act token. The watch rail no longer shows these buttons; it points to the portal tab. |
| LB-05 | Fixed | "Before I fill" reads the approval table from `GET /api/live-browser/approval`: each recipe field key with the SHA-256 of the value the engine would type. "Fill now" sends it as `approved`, which is now required. The chat card carries the table from its own read. The broker computes the table again from the profile it fills with and keeps only the fields whose hashes match. An empty list approves nothing, so every page then waits at the confirm table. |
| LB-06 | Fixed (partly) | `window.__vcfoLive` is frozen and set as a read-only, non-configurable property by the init script, before any page script runs. A page script cannot replace, delete or change it. Deferred: running the agent in an isolated world. Playwright's `evaluate` has no public isolated-world API; it needs CDP `Page.createIsolatedWorld` and `Runtime.evaluate` with a context id per frame and navigation. A page script can still patch DOM prototypes that the guards read. |
| LB-07 | Fixed (partly) | The broker task's security group allows egress on TCP 443 only (`infra/live-browser.tf`; not applied, terraform was not run). Deferred: limiting egress to the pack hosts needs a forward proxy or AWS Network Firewall with a domain list. Deferred: the Chromium sandbox needs user namespaces, which Fargate does not give. The plan is ECS on EC2 with a seccomp profile that allows them (or gVisor), then `LIVE_BROWSER_CHROMIUM_SANDBOX=1`. |
| LB-08 | Fixed | Each session uses an in-memory (incognito) browser context, so portal cookies never reach a profile folder. The broker removes any leftover `vcfo-live-*` folder when it starts. |
| LB-09 | Fixed | Start computes the card's own level and refuses (403 `not_ready`) unless it is `ready` or `practice`. |
| LB-10 | Fixed | One session per login compares a normalised key (`src/lib/live-browser/login-label.ts`). The label is saved as NFKC and trimmed. The follow-up below narrowed the key, so punctuation now stays. |
| LB-11 | Fixed | Each signed body carries a random nonce inside the MAC (`t=…,n=…,v1=…`). The broker and Suite's callback route keep the nonces seen in the last five minutes and refuse a second use. Limit: each Suite instance keeps its own set, so a replay to another App Runner instance within five minutes is not caught. |
| LB-12 | Fixed | The broker accepts a viewer token once for each use: the stream, the PDF download and the signed PDF upload. The viewer already asks for a fresh token on each connect. |
| LB-13 | Fixed | Suite writes `live_browser.viewer_join` and `live_browser.control` audit rows as the person named, with their user id and role or control. A failed live audit write is logged as an error starting with `[live-browser] LIVE_AUDIT_FAILED`, for a CloudWatch metric filter and alarm. The alarm itself is not in Terraform yet. |
| LB-14 | Skipped | Extension only; the Chrome extension is being retired. |

### Follow-ups after the review of PR #120 (branch `fix/portal-agents-followup`)

| Item | Status | What changed |
|---|---|---|
| LB-12, signature spelling | Fixed | Base64 decoding skips stray characters and extra `=`. The broker now refuses a token whose signature is not in the exact form Suite wrote. |
| LB-12, token id | Fixed | Each viewer token carries a random `jti` (32 hex characters), and the broker requires it. The used-token set is keyed on the `jti`, so two tokens signed in the same second never collide. |
| LB-13, Suite's control socket | Fixed | The token Suite signs for its own pause or resume carries `via: 'suite'`. The broker takes the control and reports it, but does not record a viewer join and does not replace the act evidence. |
| LB-12, signed PDF retry | Fixed | When the signed PDF drop fails, the broker gives the token back, so Try again works with the same token. |
| LB-05, one read | Fixed | The approval route now returns the Assist profile with the hashes. On the browser route, "Before I fill" shows that profile and "Fill now" sends those hashes, so the two cannot drift. The chat card already used one read. |
| LB-10, label key | Fixed | The key now folds only width (NFKC), case, whitespace and invisible format characters. Dots, dashes and underscores stay, so `a.b@x.com` and `ab@x.com` are two logins. |

## Controls verified

- The callback HMAC covers the exact raw body, uses `timingSafeEqual` and a 300-second window (`contract.ts:45-72`).
- A missing secret fails closed in Suite and in the broker.
- Callback operations run as the session starter, scoped to that session's engagement, task, host and run.
- Viewer tokens are bound to session, user and role, and expire after 120 seconds.
- Act is limited to the owner or an admin or manager in scope. A closed session returns 410.
- The WebSocket checks the origin and the token before upgrade.
- Broker control routes are signed and limited at the ALB to the NAT address.
- Start checks run in order: kill switch, config, pilot list, recipe, host allowlist, G21, hours cap and engagement scope.
- The start URL is built on the server from the pack's host. `packHasHost` fails closed on look-alike hosts.
- Submit, Pay, Sign, OTP and Login are blocked in code before every click and fill.
- Downloads are cancelled unless they are a PDF of at most 20 MB at the right step. Frames are never stored. Typed input is never logged.
- No portal password, OTP or cookie is in the contract.
- The extension checks the sender on every message and uses the isolated world, except for two narrow bridge calls.
- The broker runs as a non-root user.

## Gaps against the spec

- **B4:** not met in production (LB-01).
- **G11:** met at start only (LB-02).
- **G13:** not bound to the values shown, and watch viewers can confirm (LB-04, LB-05).
- **G19:** not met after a crash (LB-08).
- **G20:** not met; any watch viewer counts as attended.
- **G21:** easy to bypass (LB-10).
- **G23:** egress destination not limited (LB-07).

Fix order: LB-01, LB-03, LB-02, LB-04, then LB-05 to LB-08.
