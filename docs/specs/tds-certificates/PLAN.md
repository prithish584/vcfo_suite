# TDS certificates: plan (14 Dec 2026, plan only, nothing built)

Form 16 and Form 16A certificates from the TRACES zip, matched to each person by PAN, emailed
automatically or with a manager's approval. Built as a copy of the MIS page (pickers, tabs, upload
card, Sent tab) and the Receivables emails (People with emails, Email log with Approve).

## 1. Flow

```
 TRACES zip downloaded
        |
        +--> [Upload zip in VCFO] ----copy----> client's SharePoint folder (needs write permission)
        |
        +--> [Pull from SharePoint] <--- zip placed in the client's SharePoint folder
        |
        v
 Open zip -> one PDF per person, PAN in each file name
        |
        v
 Match PAN -> saved recipient (name, email)       no PAN / no email -> HELD with the reason
        |
        +--> AUTO    recipient's "Auto share" on -> preview -> Send all (manager)
        +--> MANUAL  staff press Share on one row -> Approvals -> manager Approve / Reject
        |
        v
 Email from the approver's Outlook, PDF attached -> Sent log (who, when, to, result, Retry)
```

## 2. Page: Compliances > TDS certificates

```
+--------------------------------------------------------------------+
| VCFO > Compliances > TDS certificates                              |
| Client [Acme Services v]  FY [2026-27 v]  Form [16A v]  Qtr [Q2 v] |
| [Upload zip]  [Pull from SharePoint]  [Send all (44)]              |
+--------------------------------------------------------------------+
| Dashboard | Uploads | Recipients | Approvals (2) | Sent log        |
+--------------------------------------------------------------------+
```

### 2a. Dashboard tab

```
 +------------+------------+------------+------------+------------+
 | IN ZIP     | MATCHED    | HELD       | WAITING    | SENT       |
 | 48         | 44         | 4          | 2          | 40         |
 +------------+------------+------------+------------+------------+

 CERTIFICATES  Q2 FY 2026-27
  File                     PAN         Recipient     Email            Status
  --------------------------------------------------------------------------
  ABCDE1234F_Q2.pdf        ABCDE1234F  Asha Rao      asha@x.com       Sent 14 Dec
  PQRSX5678K_Q2.pdf        PQRSX5678K  Vendor Two    ap@vendor2.in    Ready  [Share]
  LMNOP4321Z_Q2.pdf        LMNOP4321Z  Nova Ltd      -                HELD: no email [Add]
  form16a_scan.pdf         -           -             -                HELD: no PAN in name
  [ All 48 > ]

 BY QUARTER (FY 2026-27)
  Quarter  In zip  Sent  Held  Waiting
  Q1       46      46    0     0
  Q2       48      40    4     2      <- this one
  Q3       -       -     -     -      (zip not uploaded)

 CHECKS
  [OK] Zip read: 48 PDFs, 0 duplicates
  [!!] 4 held  [ View > ]
  [!!] Client emails are switched off for the app: nothing reaches clients yet
```

### 2b. Uploads tab (MIS upload card)

```
 +------------------------------+  +------------------------------+
 |  Drop the TRACES zip         |  |  Pull from SharePoint        |
 |  (as downloaded)             |  |  Acme > TDS certificates     |
 |  [ Choose file ]             |  |  [ Pull now ]                |
 |  [x] Also save to SharePoint |  |  Last pulled 14 Dec 10:42    |
 +------------------------------+  +------------------------------+

+--------------------------------------------------------------------+
| LAST UPLOAD  Acme_16A_Q2_2026-27.zip | 14 Dec 10:42 | by Farhath   |
+--------------------------------------------------------------------+
| Read   48 PDFs, Form 16A, Q2 FY 2026-27                            |
| [OK]   44 matched to a saved recipient                             |
| [!!]   3 PANs with no email        [ Add emails > ]                |
| [!!]   1 file with no PAN in name  [ View > ]                      |
+--------------------------------------------------------------------+
|   [ Discard ]                         [ Apply to Q2 > ]            |
+--------------------------------------------------------------------+
```

### 2c. Recipients tab (Receivables People)

```
 RECIPIENTS  Acme Services            [+ Add]  [Paste list]  [Excel]
  Name         PAN         Email            Type      Auto share
  ---------------------------------------------------------------
  Asha Rao     ABCDE1234F  asha@x.com       Employee  [on ]
  Vendor Two   PQRSX5678K  ap@vendor2.in    Vendor    [on ]
  Nova Ltd     LMNOP4321Z  (missing)        Vendor    [off]
  Acme (self)  AAACA1111A  cfo@acme.com     Client    [on ]
```

### 2d. Send all preview (dialog)

```
+-- SEND 44 CERTIFICATES  Acme  Form 16A  Q2 ------------------------+
| Each person gets only their own PDF.                               |
|  Asha Rao     asha@x.com      ABCDE1234F_Q2.pdf                    |
|  Vendor Two   ap@vendor2.in   PQRSX5678K_Q2.pdf                    |
|  ... 42 more                                                       |
| Left out: 4 held (no PAN or no email)                              |
| Subject: Form 16A for Q2 FY 2026-27 from Acme Services             |
| From: your Outlook (connected)                                     |
|                               [ Cancel ]   [ Send 44 > ]           |
+--------------------------------------------------------------------+
```

### 2e. Approvals tab (Receivables Email log, Awaiting)

```
 WAITING FOR A MANAGER   Nothing is sent until a manager approves.
  [ ] Vendor Two  ap@vendor2.in  PQRSX5678K_Q2.pdf  asked by Ravi 13:05
  [ ] Nova Ltd    ap@nova.in     LMNOP4321Z_Q2.pdf  asked by Ravi 13:07
  [ Approve selected ]  [ Approve all (2) ]  [ Reject ]
  Approved emails go from your Outlook.
```

### 2f. Sent log tab (MIS Sent / Receivables Email log)

```
  When          To              File               Way     By / approved   Result
  -------------------------------------------------------------------------------
  14 Dec 13:10  asha@x.com      ABCDE1234F_Q2.pdf  Auto    Farhath         Sent
  14 Dec 13:12  ap@vendor2.in   PQRSX5678K_Q2.pdf  Manual  Ravi / Krishna  Sent
  14 Dec 13:12  ap@nova.in      LMNOP4321Z_Q2.pdf  Manual  Ravi / Krishna  Failed: client emails off [Retry]
```

## 3. Reused from VCFO

| Part | Comes from |
|---|---|
| Client / period pickers, tabs, upload card with OK/!! lines, Apply | MIS page |
| Opening a zip safely (limits on size and count) | MIS `src/lib/mis/uploads/unzip.ts` (extend to PDFs) |
| Send dialog with preview, From your Outlook | MIS Send email |
| People with email and on/off switch | Receivables People |
| Waiting emails, Approve selected / all, send from approver's Outlook, log, Retry | Receivables Email log |
| Certificates stored on the Form 16 / 16A filing | Filing proofs (kind certificate) |
| Client SharePoint folder link, reading files | SharePoint client folder + evidence step |
| Managers' bell when something waits | Approvals |
| No email reaches a client while switched off | Client messages switch |

## 4. Options and their effects

A. How "auto" sends
  1. Fully automatic on upload or pull: no click. A wrong email or a wrong zip goes before anyone looks, and an email cannot be taken back.
  2. Preview, then one Send all click by a manager (suggested): one click, and someone sees who gets what first.
  3. Every email waits in Approvals, like Receivables since 20 Nov: safest, but a manager clicks for every batch.

B. Who receives
  1. Each deductee (employee or vendor) by PAN: what the law expects of the deductor; SBC's mailbox writes to the client's vendors, so the client should agree.
  2. The client only, all PDFs in one email: the client forwards them; simplest, least risk.
  3. Both: deductees get their own PDF, the client gets a copy or a summary.

C. Where emails come from
  1. You give a list (paste or Excel): exact.
  2. Read from the zip: likely the zip holds no emails (to confirm with your sample). Names are inside each PDF.
  Matching is by PAN only, never by name, so no one gets another person's certificate.

D. SharePoint
  1. Pull from the client's folder: works with today's read access.
  2. Save an uploaded zip to SharePoint: needs write access (Files.ReadWrite.All) approved by your Microsoft admin. That access covers every file the person can reach, not only this folder. The earlier write work (PR #149) is not merged.

E. Zip and PDF passwords
  TRACES zips and PDFs are likely password protected (to confirm). Options: type the password at upload and VCFO never stores it, or upload the PDFs already unzipped. Recipients get the PDF as TRACES made it.

F. Sending mailbox
  1. Approver's own Outlook, like Receivables (built today).
  2. The shared vcfo@sbcllp.in mailbox: one sender for clients, but needs that mailbox connected.

## 5. Build order (after your yes)

1. Tables, Recipients tab, zip upload and reading.
2. Pull from SharePoint.
3. Matching and the Dashboard.
4. Send all, Approvals, Sent log.
5. Save to SharePoint (after the admin approves write access).

Early code (schema, PAN matching, sending) is on branch claude/tds-certificates-plan-wip. No PR, nothing merged.

## As built (14 Dec 2026)

- Owner's answers: one email to each deductee; every email waits for a human approval, like the other emails in the app.
- Tables (migration `0098_tds_certificates`, additive): `tds_certificate_recipients`, `tds_certificate_uploads`, `tds_certificate_files`, `tds_certificate_shares`.
- Repository `src/db/repositories/tds-certificates.ts`; routes under `app/api/compliances/tds-certificates/`; page at `/app/compliances/tds-certificates` (admin, manager, lead) with tabs Dashboard, Uploads, Recipients, Approvals, Sent log.
- The zip password is used once to open the zip (`src/lib/tds-certificates/zip.ts`, ZipCrypto; AES zips are refused) and never stored.
- A PDF is matched ONLY by the PAN in its file name, or a PAN staff set by hand; a file with no match is held and never sent.
- Approve sends from the approver's own Outlook with the PDF attached (at most 3 MB). The client messages gate still applies.
- Save to SharePoint stays off until `SHAREPOINT_WRITE_ENABLED=true`, the Microsoft admin has granted Files.ReadWrite.All (delegated), and each person reconnects Outlook. Pull from SharePoint works with today's read access.
