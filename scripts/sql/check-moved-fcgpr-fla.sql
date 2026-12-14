-- READ-ONLY CHECK (owner, 14 Dec 2026): which clients hold data under the two registration steps
-- that left the Registrations page, `reg-20` (FC-GPR, now filed only as the Post-Incorporation
-- step `post-7`) and `reg-23` (FLA return, now only the yearly RBI compliance `fema-fla`).
--
-- Nothing was deleted when they left the page: the saved step state, the fields, the document
-- requests and the files stay under those ids. This query lists every client that has any of
-- them, so a person can decide whether anything has to be copied across. It changes nothing.
--
-- Run with psql against the live database, for example:
--   psql "$DATABASE_URL" -f scripts/sql/check-moved-fcgpr-fla.sql

WITH steps(step_id) AS (VALUES ('reg-20'), ('reg-23')),
state AS (
  SELECT e.id AS engagement_id, s.step_id,
         e.checklist_state -> s.step_id ->> 'status' AS status,
         (e.checklist_state -> s.step_id -> 'responses') IS NOT NULL
           AND (e.checklist_state -> s.step_id -> 'responses') <> '{}'::jsonb AS has_responses
  FROM engagements e CROSS JOIN steps s
  WHERE e.checklist_state ? s.step_id
),
fields AS (
  SELECT engagement_id, subject_key AS step_id, count(*) AS n
  FROM compliance_subject_fields
  WHERE subject_kind = 'registration' AND subject_key IN ('reg-20', 'reg-23')
  GROUP BY 1, 2
),
requests AS (
  SELECT engagement_id, coalesce(subject_key, step_id) AS step_id, count(*) AS n
  FROM document_request_details
  WHERE (subject_kind = 'registration' AND subject_key IN ('reg-20', 'reg-23'))
     OR (subject_kind IS NULL AND step_id IN ('reg-20', 'reg-23'))
  GROUP BY 1, 2
),
files AS (
  SELECT engagement_id, step_id, count(*) AS n
  FROM documents
  WHERE step_id IN ('reg-20', 'reg-23')
  GROUP BY 1, 2
),
post7 AS (
  SELECT e.id AS engagement_id, e.checklist_state -> 'post-7' ->> 'status' AS post7_status
  FROM engagements e
)
SELECT e.company_name,
       k.step_id,
       st.status AS step_status,
       coalesce(st.has_responses, false) AS has_answers,
       coalesce(f.n, 0) AS fields,
       coalesce(r.n, 0) AS document_requests,
       coalesce(d.n, 0) AS files,
       CASE WHEN k.step_id = 'reg-20' THEN p.post7_status END AS post_inc_fcgpr_status
FROM engagements e
CROSS JOIN steps k
LEFT JOIN state st ON st.engagement_id = e.id AND st.step_id = k.step_id
LEFT JOIN fields f ON f.engagement_id = e.id AND f.step_id = k.step_id
LEFT JOIN requests r ON r.engagement_id = e.id AND r.step_id = k.step_id
LEFT JOIN files d ON d.engagement_id = e.id AND d.step_id = k.step_id
LEFT JOIN post7 p ON p.engagement_id = e.id
WHERE coalesce(st.status, 'not-started') NOT IN ('not-started', 'not-applicable')
   OR coalesce(st.has_responses, false)
   OR coalesce(f.n, 0) > 0
   OR coalesce(r.n, 0) > 0
   OR coalesce(d.n, 0) > 0
ORDER BY e.company_name, k.step_id;
