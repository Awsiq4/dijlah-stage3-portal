-- First-semester stage-three final exams (first attempt), 2026–2027, from the
-- department's official timetable: every exam starts at 10:30 and lasts 3 hours.
-- Apply after portal subjects are provisioned.
-- Re-running keeps the owner's later edits (any row with a start time) and only
-- corrects rows still holding the earlier draft dates without a time.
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
  '10:30',
  '',
  '["A","B","C","F"]'::jsonb,
  'confirmed',
  'final-2026-2027-semester-1'
FROM (VALUES
  ('industrial-lasers', 'تطبيقات الليزر الصناعية', '2027-01-07'),
  ('digital-systems', 'الأنظمة التسلسلية الرقمية', '2027-01-07'),
  ('numerical-analysis', 'التحليلات الهندسية والعددية', '2027-01-10'),
  ('laser-safety', 'الوقاية من الليزر', '2027-01-10'),
  ('nonlinear-optics', 'بصريات لاخطية', '2027-01-12'),
  ('optoelectronics', 'الإلكترونيات البصرية', '2027-01-14'),
  ('quantum-mechanics', 'ميكانيك الكم', '2027-01-17')
) AS schedule(subject_id, title, exam_date)
-- A missing subject fails the insert through the NOT NULL constraint.
LEFT JOIN portal_subjects AS subject ON subject.id = schedule.subject_id
ON CONFLICT (id) DO UPDATE SET date = EXCLUDED.date, start_time = EXCLUDED.start_time
  WHERE portal_exams.start_time = '';

COMMIT;
