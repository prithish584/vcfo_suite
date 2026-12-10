# Inngest go-live (Stage B of the Ask reliability fixes)

Why: without Inngest, Ask folder reads and agent runs run inside the App Runner web server. App Runner
slows work that no request waits on and can restart the instance, so big reads stalled (71 of 400
files) and chats broke. With Inngest each step is its own request, so the work keeps moving.

Cost: Inngest Hobby plan is free (about 50,000 step runs a month). A capped folder read is about 25
steps; a full 400-file read is about 140. Check the live price page before choosing a paid plan.

## Safe by default (built, on this branch)
- Every scheduled job keeps only its "Run now" trigger in production until its id is listed in
  `INNGEST_CRON_ALLOW` (`src/jobs/dev-controls.ts`, `cronAllowed`). Adding the keys wakes no reminder,
  digest or email job.
- Event jobs (Ask drop, Ask run, Ask fill, WhatsApp send, compliance generate and others) do run once
  the keys are set. They already run today, inline, when their send fails, so this changes where they
  run, not whether.

## Steps (owner)
1. Create a free Inngest account and an app. Copy the Event key and the Signing key.
2. Put them in Secrets Manager: `vcfo-suite/INNGEST_EVENT_KEY`, `vcfo-suite/INNGEST_SIGNING_KEY`.
3. Add both to App Runner (`infra/app.tf`, the secrets map), with `INNGEST_CRON_ALLOW` empty. Snapshot
   RDS, then deploy.
4. In Inngest, sync the app at `https://vcfosuite.com/api/inngest`. Check that the Ask functions appear.
5. Try "fill all" on one client. The progress should keep moving with the panel closed.
6. Turn on scheduled jobs one at a time by adding ids to `INNGEST_CRON_ALLOW`.

## Scheduled jobs (29), audit
"EventBridge" means the job's work is already called by an AWS rule (`infra/cron.tf`): do not allow it
in Inngest too, or it runs twice.

| Job id | Schedule | What it does | Advice |
|---|---|---|---|
| ask-index-sweep | 02:00 IST daily | Refreshes the Ask search index | Safe first |
| dev-cleanup | 03:00 IST daily | Purges old failed emails and export files | Safe first |
| service-checks | every 5 min | Records health checks of outside services | Safe first |
| kpi-snapshots | 1st of month 00:05 IST | Stores monthly KPI figures | Safe first |
| compliance-task-repeat-sweep | 06:15 IST daily | Creates the next repeating compliance task | Safe, writes data |
| compliance-generate | 06:00 UTC daily | Rebuilds compliance calendars | Safe, writes data |
| announcement-feeds | 06:00 IST daily | Reads regulator feeds | Safe, outside calls |
| receivables-fx-rates | 14:30 IST weekdays | Fetches exchange rates | Safe, outside calls |
| watch-check | hourly :07 | Checks watched portals | Owner: outside calls |
| watch-daily-summary | 18:00 IST daily | Watch summary message | Owner: sends |
| gstn-session-refresh | every 15 min | Keeps GST portal sessions alive | Owner: GST portal logins |
| gst-notices-daily | 07:47 IST daily | Reads GST notices | Owner: GST portal |
| gst-registration-start | 08:30 IST daily | Starts GST registration work | Owner |
| live-browser-reaper | every 5 min | Ends idle live browser sessions | EventBridge exists: keep off here |
| receivables-rollup | hourly :05 IST | Receivables roll-up | EventBridge exists: keep off here |
| receivables-leadership-digest | hourly :10 IST | Leadership digest (waits for approval) | EventBridge exists: keep off here |
| daily-digest | hourly :01 | Staff digest email | Owner: emails staff |
| weekly-digest | Mon 09:00 IST | Weekly email | Owner: emails staff |
| my-day-email | 08:40 IST weekdays | "My day" email | Owner: emails staff |
| saved-reports-send | 07:00 IST daily | Emails saved reports | Owner: emails |
| budget-alerts | 07:30 UTC daily | Budget alert emails | Owner: emails |
| expiry-alerts | 07:40 IST daily | Expiry alert emails | Owner: emails |
| board-meeting-reminders | 08:20 IST daily | Board meeting reminders | Owner: may email clients |
| compliance-reminders | 07:00 UTC daily | Compliance reminders | Owner: may email clients |
| compliance-task-reminders | 08:30 IST daily | Task reminders | Owner: emails |
| request-list-reminders | hourly | Document request reminders | Owner: emails clients |
| field-ask-reminders | 09:00 IST daily | Reminders for asked fields | Owner: emails clients |
| assist-filing-deadlines | 08:40 IST daily | Filing deadline nudges | Owner |

Client emails also pass the `CLIENT_MESSAGES` gate, which is off in production, so a job that emails
clients sends nothing to a client address until that gate is turned on.
