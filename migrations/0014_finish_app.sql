-- Migration 0014: the pieces that finish the app
--   user_preferences     settings that follow the student to any device (/settings/)
--   exam_sittings        past papers and custom practice exams, timed or not (/exams/)
--   question_workings    saved working for homework and exams: ink, typed answer, photos
--   class_notices        a teacher's notices, SAC dates and exam dates for a class
--   question_notes       a student's private note on a question
--   question_reports     "something's wrong with this question"

CREATE TABLE `user_preferences` (
    `user_id`        TEXT PRIMARY KEY NOT NULL REFERENCES `users` (`id`) ON DELETE CASCADE,
    `settings_json`  TEXT NOT NULL,
    `updated_at`     INTEGER DEFAULT (unixepoch() * 1000) NOT NULL,
    CONSTRAINT `ck_user_preferences_settings` CHECK (json_valid(`settings_json`) AND json_type(`settings_json`) = 'object')
);

-- One go at a paper (paper_id) or at a set the student built (paper_id NULL). Answers stay
-- here until it's handed in; only then do they become question_attempts.
CREATE TABLE `exam_sittings` (
    `id`              TEXT PRIMARY KEY NOT NULL,
    `user_id`         TEXT NOT NULL REFERENCES `users` (`id`) ON DELETE CASCADE,
    `subject_id`      TEXT NOT NULL REFERENCES `subjects` (`id`) ON DELETE CASCADE,
    `paper_id`        TEXT REFERENCES `papers` (`id`) ON DELETE SET NULL,
    `title`           TEXT NOT NULL,
    `questions_json`  TEXT NOT NULL CHECK (json_valid(`questions_json`)),               -- [question id]
    `answers_json`    TEXT DEFAULT '{}' NOT NULL CHECK (json_valid(`answers_json`)),    -- { id: { o?: 'B', f?: 1 } }
    `marks_json`      TEXT DEFAULT '{}' NOT NULL CHECK (json_valid(`marks_json`)),      -- { id: marks }
    `reading_seconds` INTEGER DEFAULT 0 NOT NULL CHECK (`reading_seconds` >= 0),
    `limit_seconds`   INTEGER CHECK (`limit_seconds` IS NULL OR `limit_seconds` > 0),   -- NULL: no time limit
    `max_score`       REAL NOT NULL CHECK (`max_score` > 0),
    `started_at`      INTEGER NOT NULL,
    `submitted_at`    INTEGER,
    `updated_at`      INTEGER DEFAULT (unixepoch() * 1000) NOT NULL
);
CREATE INDEX `ix_exam_sittings_user` ON `exam_sittings` (`user_id`, `subject_id`, `started_at`);
CREATE INDEX `ix_exam_sittings_paper` ON `exam_sittings` (`paper_id`);

-- The ink is a JSON file and the photos are images in the private R2 bucket (w/<user>/...).
CREATE TABLE `question_workings` (
    `user_id`      TEXT NOT NULL REFERENCES `users` (`id`) ON DELETE CASCADE,
    `context`      TEXT NOT NULL CHECK (`context` LIKE 'hw:%' OR `context` LIKE 'ex:%'),  -- hw:<assignment>, ex:<sitting>
    `question_id`  TEXT NOT NULL REFERENCES `questions` (`id`) ON DELETE CASCADE,
    `ink_key`      TEXT,
    `typed`        TEXT CHECK (`typed` IS NULL OR length(`typed`) <= 8000),
    `photos_json`  TEXT DEFAULT '[]' NOT NULL CHECK (json_valid(`photos_json`)),          -- [{ id, key, type }]
    `updated_at`   INTEGER DEFAULT (unixepoch() * 1000) NOT NULL,
    PRIMARY KEY (`user_id`, `context`, `question_id`)
);
CREATE INDEX `ix_question_workings_context` ON `question_workings` (`context`);

CREATE TABLE `class_notices` (
    `id`          TEXT PRIMARY KEY NOT NULL,
    `class_id`    TEXT NOT NULL REFERENCES `classes` (`id`) ON DELETE CASCADE,
    `created_by`  TEXT REFERENCES `users` (`id`) ON DELETE SET NULL,
    `kind`        TEXT DEFAULT 'notice' NOT NULL CHECK (`kind` IN ('notice', 'sac', 'exam')),
    `title`       TEXT NOT NULL CHECK (length(`title`) BETWEEN 1 AND 80),
    `body`        TEXT CHECK (`body` IS NULL OR length(`body`) <= 1000),
    `event_date`  TEXT CHECK (`event_date` IS NULL OR `event_date` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    `created_at`  INTEGER DEFAULT (unixepoch() * 1000) NOT NULL,
    `updated_at`  INTEGER DEFAULT (unixepoch() * 1000) NOT NULL,
    CONSTRAINT `ck_class_notices_date` CHECK (`kind` = 'notice' OR `event_date` IS NOT NULL)
);
CREATE INDEX `ix_class_notices_class` ON `class_notices` (`class_id`, `event_date`);

CREATE TABLE `question_notes` (
    `user_id`      TEXT NOT NULL REFERENCES `users` (`id`) ON DELETE CASCADE,
    `question_id`  TEXT NOT NULL REFERENCES `questions` (`id`) ON DELETE CASCADE,
    `body`         TEXT NOT NULL CHECK (length(`body`) BETWEEN 1 AND 2000),
    `updated_at`   INTEGER DEFAULT (unixepoch() * 1000) NOT NULL,
    PRIMARY KEY (`user_id`, `question_id`)
);

CREATE TABLE `question_reports` (
    `id`           TEXT PRIMARY KEY NOT NULL,
    `user_id`      TEXT REFERENCES `users` (`id`) ON DELETE SET NULL,
    `question_id`  TEXT NOT NULL REFERENCES `questions` (`id`) ON DELETE CASCADE,
    `kind`         TEXT NOT NULL CHECK (`kind` IN ('image', 'answer', 'solution', 'other')),
    `body`         TEXT CHECK (`body` IS NULL OR length(`body`) <= 1000),
    `status`       TEXT DEFAULT 'open' NOT NULL CHECK (`status` IN ('open', 'resolved')),
    `resolved_by`  TEXT REFERENCES `users` (`id`) ON DELETE SET NULL,
    `resolved_at`  INTEGER,
    `created_at`   INTEGER DEFAULT (unixepoch() * 1000) NOT NULL
);
CREATE INDEX `ix_question_reports_status` ON `question_reports` (`status`, `created_at`);
CREATE INDEX `ix_question_reports_question` ON `question_reports` (`question_id`);
