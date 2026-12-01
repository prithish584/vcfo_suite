# MIS · wireframes (agreed in chat, 30 Nov 2026)

Plain-ASCII wireframes the owner approved. All figures, names and customers are samples.

## 1 · MIS page, Dashboard tab

```
+------------------------------------------------------------+
| VCFO > MIS                                                 |
| Entity [Acme Services v]   Month [Apr-26 v]                |
| Status: DRAFT  (2 changes not published)                   |
| [Update]  [Send email]  [Share v]  [Excel]                 |
+------------------------------------------------------------+
| Dashboard|Salaries|Employees|Uploads|Versions|Sent         |
+------------------------------------------------------------+

 KPI TILES
 +------------+------------+------------+------------+
 | REVENUE    | EBITDA     | EBITDA %   | CASH       |
 | Rs 3.13 Cr | Rs 62.5 L  | 20.0%      | Rs 4.10 Cr |
 | +4% vs Mar | +1.6 L     | -0.3 pts   | +9 L       |
 +------------+------------+------------+------------+

 REVENUE BY SERVICE LINE   (donut in the app)
   BSS        ############################## 74%
   TA         #####                          13%
   Workspace  ###                             8%
   Markup     #                               3%
   Other      #                               2%

 REVENUE TO PROFIT  (Rs lakh, waterfall in the app)
   Revenue                   312.6
   - Direct costs           -228.4
   - Overheads               -21.7
   = EBITDA                   62.5   20.0%
   + Other income (FX)        -0.4
   - Depreciation             -0.5
   - Interest                 -1.8
   = PAT                      59.8

 SERVICE LINES  (Rs lakh)
   Line           Rev  Direct     OH   EBITDA  EBITDA%
   ---------------------------------------------------
   TA            41.3     0.0    6.2     35.1    85.0%
   BSS          231.0   196.5    0.0     34.5    14.9%
   Workspace     26.4    31.9    0.0     -5.5   -20.8% !
   Markup         8.1     0.0    0.0      8.1   100.0%
   Other          5.8     0.0    0.0      5.8   100.0%
   Corp OH          -       -   15.5    -15.5         
   ---------------------------------------------------
   TOTAL        312.6   228.4   21.7     62.5    20.0%

 CUSTOMERS  (staff cost from entomo, sample)
   Customer           Hours   Cost L   
   ------------------------------------
   Client A           1,240     14.2   ##############
   Client B             980     11.6   ############
   Client K (2 sites)   860      9.8   ##########
   Client C             610      6.1   ######
   Client D             540      5.4   #####
   Acme-Internal        720      8.9   (overhead)
   [ All 22 customers > ]

 STAFF COST BY SERVICE LINE   (donut in the app)
   TA            #################### 41%
   BSS - HR Ops  ###########          22%
   Client mgmt   #########            18%
   Management    #######              14%
   BSS - IT      ###                   5%

 CHECKS
   [OK] Trial balance tallies (Dr = Cr)
   [OK] 188 ledgers, 0 not mapped
   [OK] entomo: 52 employees, all matched
   [!!] entomo gross 2.10 Cr vs Tally 2.30 Cr
        [ Add note ]
   [--] Corporate OH not allocated   [ Set % ]

 CFO NOTES  (these go into the email)
   MARGIN  Workspace is -21%: rent 31.9 L vs fee 26.4 L
   OH      Corporate OH not allocated across lines yet
   [ + Add note ]
```

## 2 · Uploads tab

```
 UPLOADS
 +----------------------------+  +----------------------------+
 |                            |  |                            |
 |  Drop entomo report        |  |  Drop Tally trial balance  |
 |  (as downloaded, .xlsx)    |  |  (as exported, .xlsx)      |
 |                            |  |                            |
 |  [ Choose file ]           |  |  [ Choose file ]           |
 |                            |  |                            |
 +----------------------------+  +----------------------------+

+------------------------------------------------------------+
| LAST UPLOAD                                                |
| Cost-Centre_TimeSheet_Allocation.xlsx                      |
| Sheet APR'26 | 30 Nov 10:42 | by manager                   |
+------------------------------------------------------------+
| Read   52 employees, 26 client columns                     |
|        Rs 2.10 Cr gross, 7,412 hours                       |
|                                                            |
| [OK]   49 employees matched                                |
| [!!]   3 new employees            [ Set up > ]             |
|        New Hire 1, New Hire 2, New Hire 3                  |
| [!!]   2 new client columns       [ Map > ]                |
|        Client N, Client R                                  |
| [!!]   2 hours mismatches         [ View > ]               |
|        Employee 9: 112 h, 0 h on clients                   |
|        Employee 10: hours but no gross                     |
+------------------------------------------------------------+
|   [ Discard ]                [ Apply to Apr-26 > ]         |
+------------------------------------------------------------+
```

## 3 · New employee card (set up once)

```
+-- NEW EMPLOYEE FOUND ----------------------------+
| From entomo:                                     |
|   New Hire 1 | Gross Rs 1,10,000 | 152 h         |
|                                                  |
| Employee ID    [ 000068          ]               |
|                or [ match to existing v ]        |
| Department     [ HR            v ]               |
| Service line   [ TA            v ]               |
| Sub-line       [ HR            v ]               |
| From month     [ Apr-26        v ]               |
|                                                  |
| [x] Remember this name for future uploads        |
|                                                  |
|        [ Skip for now ]      [ Save, next > ]    |
+--------------------------------------------------+
```

## 4 · Employees tab (replaces "Sevice Line Alloc")

```
+-- EMPLOYEES -----------------------------------------------+
| [Search____]  Line [All v]  Dept [All v]                   |
| [ + Add ]  [ Import "Sevice Line Alloc" sheet ]            |
+------------------------------------------------------------+
| ID      Name                Dept        Service line       |
| 000001  Employee 01         Management  Management         |
| 000002  Employee 02         HR          Management         |
| 000003  Employee 03         Operations  BSS - IT           |
| 000008  Employee 04         Sales       Client mgmt        |
| 000010  Employee 05         HR          TA                 |
| 000068  New Hire 1          HR          TA            new  |
| ...                                                        |
+------------------------------------------------------------+
| Click a row: edit, move line from a month,                 |
| mark as left. History is kept.                             |
| Also known as: "Old Spelling Of Name 7" [x] [+]            |
+------------------------------------------------------------+
```

## 5 · Salaries tab

```
+-- SALARIES  Apr-26 ----------------------------------------+
| View: (o) Cost  ( ) Hours       [ Excel, sheet layout ]    |
+------------------------------------------------------------+
| Employee       Line        Gross    Hrs  Client A Client D |
| Employee 03    BSS-IT    100,000    144    8,333   16,667  |
| Employee 08    BSS-HR     50,000    152   13,158   12,500  |
|!Employee 9     BSS-HR    120,000    112        -        -  |
| ...  (one column per client, scrolls right)                |
+------------------------------------------------------------+
| TOTAL                    2.10 Cr  7,412   12.3 L    5.4 L  |
+------------------------------------------------------------+
| ! Employee 9: 112 h logged, 0 h on clients                 |
|   Rs 1,20,000 goes to "Unallocated"  [Note] [Fix]          |
+------------------------------------------------------------+
```

## 6 · Send email

```
+-- SEND MIS  Acme  Apr-26 ----------------------------------+
| Lists: (Same as last time) (Leadership)                    |
|        (Finance team) (Empty)                              |
|                                                            |
| To   [ founder@client.. x ][ cfo@client.com x ][+]         |
| Cc   [ finance@client.. x ][ accounts@client x ][+]        |
| Bcc  [+]                                                   |
|                                                            |
| Subject                                                    |
| [ Acme | MIS April 2026 | EBITDA 62.5 L (20.0%) ]          |
|                                                            |
| Include  [x] KPI tiles      [x] Service lines              |
|          [x] Top customers  [x] CFO notes                  |
|          [ ] Salary detail                                 |
| Attach   [x] MIS pack .xlsx [ ] PDF                        |
+------------------------------------------------------------+
| Preview  (see 7)                                           |
+------------------------------------------------------------+
| From: your Outlook   (connected)                           |
|                         [ Cancel ]   [ Send > ]            |
+------------------------------------------------------------+
```

## 7 · Email as received

```
+-- EMAIL AS RECEIVED ---------------------------------------+
| From: SBC manager                                          |
| To:   Founder, CFO       Cc: Finance, COO                  |
| Subj: Acme | MIS April 2026 | EBITDA 62.5 L                |
+------------------------------------------------------------+
| VCFO SUITE . BY SBC                     Apr-26             |
| Acme Services - Monthly MIS                                |
|                                                            |
|  Revenue      EBITDA      EBITDA %    Cash                 |
|  Rs 3.13 Cr   Rs 62.5 L   20.0%       Rs 4.10 Cr           |
|                                                            |
| SERVICE LINES  (Rs lakh)                                   |
|   Line         Revenue   EBITDA  EBITDA%                   |
|   BSS            231.0     34.5    14.9%                   |
|   TA              41.3     35.1    85.0%                   |
|   Workspace       26.4     -5.5   -20.8% !                 |
|   Markup           8.1      8.1     100%                   |
|   Other            5.8      5.8     100%                   |
|   Corp OH            -    -15.5                            |
|   TOTAL          312.6     62.5    20.0%                   |
|                                                            |
| TOP CUSTOMERS BY STAFF COST                                |
|   Client A 14.2 L | Client B 11.6 L | Client K 9.8 L       |
|                                                            |
| CFO NOTES - needs your decision                            |
|   MARGIN  Workspace -21%: rent 31.9 L vs fee 26.4 L        |
|   OH      Corporate OH not yet allocated                   |
|                                                            |
| Attached: Acme_MIS_Apr-26.xlsx                             |
| [ Open in VCFO > ]                                         |
| Reply to this email with questions. SBC Finance            |
+------------------------------------------------------------+
```

## A · CFO notes, empty

```
+-- CFO NOTES  Apr-26 ---------------------------------------+
| Nothing yet for Apr-26.                                    |
|                                                            |
| AI reads this month's MIS and writes short notes           |
| on what changed and what needs a decision.                 |
|                                                            |
| Tone [ CFO, short v ]   Notes [ 3-5 v ]                    |
| Focus [x] Margin  [x] Service lines  [x] Customers         |
|       [x] Salaries [x] Cash  [x] Checks  [ ] Tax           |
|                                                            |
|                    [ * Generate notes ]                    |
|                    [ + Write my own   ]                    |
+------------------------------------------------------------+
```

## B · CFO notes, generating

```
+-- CFO NOTES  Apr-26 ---------------------------------------+
| Generating...                                              |
|   [OK] Reading Apr-26 MIS                                  |
|   [OK] Comparing with Mar-26 and YTD                       |
|   [..] Writing notes                                       |
|   [  ] Checking every number against the MIS               |
|                                                            |
|                               [ Cancel ]                   |
+------------------------------------------------------------+
```

## C · CFO notes, AI drafts

```
+-- CFO NOTES  Apr-26 ---------------------------------------+
| AI DRAFT - review before sending     [ Regenerate ]        |
+------------------------------------------------------------+
| 1  MARGIN                            needs decision        |
|    Workspace lost Rs 5.5 L (-21%): rent Rs 31.9 L          |
|    vs fees Rs 26.4 L. Reprice or cut space.                |
|    Source: Service lines > Workspace  [OK] numbers         |
|    [ Accept ]  [ Edit ]  [ Drop ]  [ Rewrite v ]           |
+------------------------------------------------------------+
| 2  SALARIES                          info                  |
|    entomo gross Rs 2.10 Cr is Rs 20 L below Tally          |
|    salary ledgers Rs 2.30 Cr. Likely PF/gratuity.          |
|    Source: Checks > salary reconcile  [OK] numbers         |
|    [ Accept ]  [ Edit ]  [ Drop ]  [ Rewrite v ]           |
+------------------------------------------------------------+
| 3  CUSTOMERS                         info                  |
|    Client A took the most staff time: 1,240 h,             |
|    Rs 14.2 L, 18% of client hours.                         |
|    Source: Customers  [!!] 18% not found in MIS            |
|    [ Accept ]  [ Edit ]  [ Drop ]  [ Rewrite v ]           |
+------------------------------------------------------------+
| Accepted 0 of 3        [ Accept all [OK] ]                 |
+------------------------------------------------------------+
```

## D · Edit a note

```
+-- EDIT NOTE -----------------------------------------------+
| Category  [ MARGIN          v ]                            |
| Flag      ( ) Info  (o) Needs decision                     |
| Text                                                       |
| [ Workspace lost Rs 5.5 L (-21%): rent         ]           |
| [ Rs 31.9 L vs fees Rs 26.4 L. Reprice or cut. ]           |
|                                                            |
| Rewrite: [Shorter] [More formal] [For founder]             |
|          [Add action] [Plain English]                      |
|                                                            |
| Edited by you - AI label removed on save                   |
|                         [ Cancel ]  [ Save ]               |
+------------------------------------------------------------+
```

## Monthly flow

```
  ( Month ends )
        |
        v
  [ Uploads: drop Tally trial balance ]   ledgers mapped from memory
        |
        v
  [ Uploads: drop entomo report ]
        |
        v
  < anything new? > --yes--> [ set up once: card 3 ]
        | no                         |
        |<---------------------------+
        v
  [ Dashboard ] -> < checks OK or noted? > --no--> fix / add note
        | yes
        v
  [ Generate / accept CFO notes ] -> [ Update ] -> version saved
        |
        v
  [ Send email ] -> To / Cc / Bcc -> preview -> Send -> [ Sent tab ]
```

## Tabs

```
  Dashboard  KPIs, service lines, customers, checks, notes
  Salaries   hours and cost grid in the sheet's layout
  Employees  ID, department, service line, aliases, history
  Uploads    entomo report and Tally TB, as downloaded
  Versions   every Update, compare
  Sent       every email, To/Cc, version, resend
```
