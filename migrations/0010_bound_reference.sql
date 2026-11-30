-- Migration 0010: a student's bound reference
--
-- Students add questions to their bound reference from the practice screen with one
-- tap. Each question files itself under its study design area (question_area_tags) and
-- keeps the question's name as its title; the student can change any of that later.
-- The /reference/ page lays the questions out for printing (full page, two columns,
-- cards or summary, A4 or A5) and the student prints or saves it as a PDF.
--
-- bound_reference_items: one row per (student, question).
--   title          NULL: the question's name (questions.source_ref)
--   study_area_id  NULL: the question's own area, so it stays filed correctly if the
--                  bank's tagging changes; set only when the student moves it
--   show_*         what prints with this question (the page-wide switches also apply)
--   scale          the question's own size, 60% to 160%
--   working_key    a cropped PNG of the student's working space, in the private R2
--                  bucket under reference/<user id>/, served only to its owner
-- bound_reference_settings: one row per (student, subject), the print layout last used.
--
-- Bound references are allowed in General Mathematics (both exams), Mathematical Methods
-- and Specialist Mathematics (Exam 2 only). Other subjects can't add questions; the
-- rule lives in worker/src/lib/reference.js.

CREATE TABLE `bound_reference_items` (
    `id`             TEXT PRIMARY KEY NOT NULL,
    `user_id`        TEXT NOT NULL REFERENCES `users` (`id`) ON DELETE CASCADE,
    `question_id`    TEXT NOT NULL REFERENCES `questions` (`id`) ON DELETE CASCADE,
    `subject_id`     TEXT NOT NULL REFERENCES `subjects` (`id`) ON DELETE CASCADE,
    `title`          TEXT CHECK (`title` IS NULL OR length(`title`) BETWEEN 1 AND 80),
    `study_area_id`  TEXT REFERENCES `study_areas` (`id`) ON DELETE SET NULL,
    `note`           TEXT CHECK (`note` IS NULL OR length(`note`) <= 500),
    `show_question`  INTEGER DEFAULT 1 NOT NULL CHECK (`show_question` IN (0, 1)),
    `show_solution`  INTEGER DEFAULT 1 NOT NULL CHECK (`show_solution` IN (0, 1)),
    `show_working`   INTEGER DEFAULT 1 NOT NULL CHECK (`show_working` IN (0, 1)),
    `show_note`      INTEGER DEFAULT 1 NOT NULL CHECK (`show_note` IN (0, 1)),
    `scale`          REAL DEFAULT 1 NOT NULL CHECK (`scale` BETWEEN 0.6 AND 1.6),
    `position`       INTEGER DEFAULT 0 NOT NULL,
    `working_key`    TEXT,
    `working_w`      INTEGER,
    `working_h`      INTEGER,
    `created_at`     INTEGER DEFAULT (unixepoch() * 1000) NOT NULL,
    `updated_at`     INTEGER DEFAULT (unixepoch() * 1000) NOT NULL
);
CREATE UNIQUE INDEX `ux_bound_reference_items` ON `bound_reference_items` (`user_id`, `question_id`);
CREATE INDEX `ix_bound_reference_items_user` ON `bound_reference_items` (`user_id`, `subject_id`, `position`);

CREATE TABLE `bound_reference_settings` (
    `user_id`        TEXT NOT NULL REFERENCES `users` (`id`) ON DELETE CASCADE,
    `subject_id`     TEXT NOT NULL REFERENCES `subjects` (`id`) ON DELETE CASCADE,
    `layout`         TEXT DEFAULT 'two' NOT NULL CHECK (`layout` IN ('full', 'two', 'cards', 'summary')),
    `paper`          TEXT DEFAULT 'A4' NOT NULL CHECK (`paper` IN ('A4', 'A5')),
    `flow`           INTEGER DEFAULT 1 NOT NULL CHECK (`flow` IN (0, 1)),
    `contents`       INTEGER DEFAULT 1 NOT NULL CHECK (`contents` IN (0, 1)),
    `tabs`           INTEGER DEFAULT 1 NOT NULL CHECK (`tabs` IN (0, 1)),
    `size`           REAL DEFAULT 1 NOT NULL CHECK (`size` BETWEEN 0.6 AND 1.4),
    `show_question`  INTEGER DEFAULT 1 NOT NULL CHECK (`show_question` IN (0, 1)),
    `show_solution`  INTEGER DEFAULT 1 NOT NULL CHECK (`show_solution` IN (0, 1)),
    `show_working`   INTEGER DEFAULT 1 NOT NULL CHECK (`show_working` IN (0, 1)),
    `show_note`      INTEGER DEFAULT 1 NOT NULL CHECK (`show_note` IN (0, 1)),
    `updated_at`     INTEGER DEFAULT (unixepoch() * 1000) NOT NULL,
    PRIMARY KEY (`user_id`, `subject_id`)
);

CREATE TRIGGER `trg_bound_reference_items_updated_at` AFTER UPDATE ON `bound_reference_items`
FOR EACH ROW WHEN NEW.`updated_at` = OLD.`updated_at`
BEGIN
    UPDATE `bound_reference_items` SET `updated_at` = (unixepoch() * 1000) WHERE `id` = NEW.`id`;
END;
