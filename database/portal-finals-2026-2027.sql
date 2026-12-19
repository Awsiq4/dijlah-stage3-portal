-- First-semester stage-three final exams (first attempt), 2026–2027.
-- Apply after portal subjects are provisioned. Start times were not announced
-- in the official timetable, so they stay empty until the owner edits them.
-- Re-running preserves later edits to any exam already imported under its stable ID.
BEGIN;

ALTER TABLE portal_exams ADD COLUMN IF NOT EXISTS schedule_id TEXT;
ALTER TABLE portal_exams ADD COLUMN IF NOT EXISTS schedule_updated_at TIMESTAMPTZ;

INSERT INTO portal_exams
  (id, subject_id, title, type, date, start_time, room, sections, status, schedule_id)
SELECT
  'final-2026-2027-semester-1-' || schedule.subject_id,
  subject.id,
  schedule.title,
  'Final',
  schedule.exam_date,
  '',
  '',
  '["A","B","C","F"]'::jsonb,
  'confirmed',
  'final-2026-2027-semester-1'
FROM (VALUES
  ('laser-safety', 'الوقاية من الليزر', '2027-01-05'),
  ('numerical-analysis', 'التحليلات الهندسية والعددية', '2027-01-05'),
  ('industrial-lasers', 'تطبيقات الليزر الصناعية', '2027-01-10'),
  ('quantum-mechanics', 'ميكانيك الكم', '2027-01-10'),
  ('digital-systems', 'الأنظمة التسلسلية الرقمية', '2027-01-12'),
  ('optoelectronics', 'الإلكترونيات البصرية', '2027-01-14'),
  ('nonlinear-optics', 'بصريات لاخطية', '2027-01-17')
) AS schedule(subject_id, title, exam_date)
-- A missing subject fails the insert through the NOT NULL constraint.
LEFT JOIN portal_subjects AS subject ON subject.id = schedule.subject_id
ON CONFLICT (id) DO NOTHING;

COMMIT;
