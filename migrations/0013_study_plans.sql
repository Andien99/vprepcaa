-- Migration 0013: each student's daily-question set-up
-- study_plans
--
-- One row per student, written by /welcome/daily/ (PUT /api/v1/me/study-plan). Without a
-- row the Worker uses the defaults in worker/src/lib/plan.js (6 questions a day, every
-- day, mistakes and spaced review on, everything the class has opened), so nothing
-- changes for a student who never opens the set-up.
--
-- settings_json (checked and filled in by plan.js, never trusted as sent):
--   cadence    'daily' | 'weekly'
--   perDay     questions a day for each subject (daily)
--   perWeek    questions a week for each subject (weekly)
--   days       weekdays with a set, 0 = Sunday (daily); other days are rest days, which
--              don't break the streak
--   mistakes   bring back questions answered wrong
--   review     spaced review of questions answered right
--   level      'easier' | 'mixed' | 'harder'
--   subjects   { [subject code]: { on: boolean, areas: string[] } }, areas being
--              study_areas.code (Units and areas of study); empty means everything open

CREATE TABLE `study_plans` (
    `user_id`        TEXT PRIMARY KEY NOT NULL REFERENCES `users` (`id`) ON DELETE CASCADE,
    `settings_json`  TEXT NOT NULL,
    `created_at`     INTEGER DEFAULT (unixepoch() * 1000) NOT NULL,
    `updated_at`     INTEGER DEFAULT (unixepoch() * 1000) NOT NULL,
    CONSTRAINT `ck_study_plans_settings` CHECK (json_valid(`settings_json`) AND json_type(`settings_json`) = 'object')
);
