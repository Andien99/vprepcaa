-- Migration 0015: non-stop practice (/practice/?mode=nonstop)
--   practice_runs              one go at it: questions kept coming until the student stopped
--   question_attempts.run_id   the answers given in that go, so teachers can see it as one piece

CREATE TABLE `practice_runs` (
    `id`          TEXT PRIMARY KEY NOT NULL,
    `user_id`     TEXT NOT NULL REFERENCES `users` (`id`) ON DELETE CASCADE,
    `subject_id`  TEXT NOT NULL REFERENCES `subjects` (`id`) ON DELETE CASCADE,
    `started_at`  INTEGER NOT NULL,
    `last_at`     INTEGER NOT NULL
);
CREATE INDEX `ix_practice_runs_user` ON `practice_runs` (`user_id`, `subject_id`, `started_at`);

ALTER TABLE `question_attempts` ADD COLUMN `run_id` TEXT REFERENCES `practice_runs` (`id`) ON DELETE SET NULL;
CREATE INDEX `ix_question_attempts_run` ON `question_attempts` (`run_id`) WHERE `run_id` IS NOT NULL;
