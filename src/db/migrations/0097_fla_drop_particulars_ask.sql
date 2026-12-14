-- FLA return (registration step reg-23): the "Foreign liabilities and assets particulars" upload is
-- no longer asked for (Farhath, 2026-12-14). The step's paper list in src/data/checklist.ts drops it.
-- A request for that paper that staff already sent to a client stays open on the client's portal,
-- so cancel each one that is still pending and has no file. Requests that hold a file are kept,
-- so no upload is lost. Safe to run more than once.
UPDATE "document_requests" r
SET "status" = 'cancelled', "closed_at" = now()
WHERE r."status" = 'pending'
  AND lower(btrim(r."title")) = 'foreign liabilities and assets particulars'
  AND NOT EXISTS (SELECT 1 FROM "document_request_files" f WHERE f."request_id" = r."id");
