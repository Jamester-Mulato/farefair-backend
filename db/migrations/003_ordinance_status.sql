-- Ordinance uploads can now be processed in the background while the admin
-- waits on the review page, and the AI can explicitly report that a file is
-- not a fare matrix at all.
ALTER TABLE ordinance_uploads
  DROP CONSTRAINT IF EXISTS ordinance_uploads_status_check;

ALTER TABLE ordinance_uploads
  ADD CONSTRAINT ordinance_uploads_status_check
  CHECK (status IN ('processing', 'parsed', 'ocr', 'scan',
                    'not_matrix', 'error', 'applied'));
