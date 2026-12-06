-- Migration 0012: General Mathematics by Unit and Area of Study, not textbook chapters
--
-- General's chapters were the Cambridge textbook's chapters (CH1-CH14) and its topics
-- were textbook exercises (1A, 1F...). The site now refers to topics by Unit and Area of
-- Study only, like Methods and Chemistry. This folds the eleven textbook chapters into the
-- four Areas of Study of the 2023-2027 study design:
--   Unit 3 AoS 1 Data analysis                       <- CH1-CH5
--   Unit 3 AoS 2 Recursion and financial modelling   <- CH7, CH8
--   Unit 4 AoS 1 Matrices                            <- CH10, CH11
--   Unit 4 AoS 2 Networks and decision mathematics   <- CH13, CH14
-- Topics keep their ids and titles (so question tags, attempts and mastery carry over);
-- their textbook codes become plain T-codes, which the site doesn't show. Teacher
-- open/locked settings move to the new chapter (the most open setting wins).
-- Only touches rows with the importer's ids (ch_gen34_NN), so dev seed data is left alone.

INSERT INTO chapters (id, subject_id, code, title, position)
SELECT x.id, s.id, x.code, x.title, x.pos
FROM subjects s,
  (SELECT 'ch_gen34_u3a1' AS id, 'U3A1' AS code, 'Unit 3 AoS 1: Data analysis' AS title, 101 AS pos
   UNION ALL SELECT 'ch_gen34_u3a2', 'U3A2', 'Unit 3 AoS 2: Recursion and financial modelling', 102
   UNION ALL SELECT 'ch_gen34_u4a1', 'U4A1', 'Unit 4 AoS 1: Matrices', 103
   UNION ALL SELECT 'ch_gen34_u4a2', 'U4A2', 'Unit 4 AoS 2: Networks and decision mathematics', 104) x
WHERE s.code = 'GEN34' AND EXISTS (SELECT 1 FROM chapters WHERE id GLOB 'ch_gen34_[0-9][0-9]');

-- Which new chapter each textbook chapter goes to (by its number).
CREATE TABLE gen_aos_map AS
SELECT c.id AS old_id, c.position AS n,
  CASE WHEN c.position <= 5 THEN 'ch_gen34_u3a1' WHEN c.position <= 8 THEN 'ch_gen34_u3a2'
       WHEN c.position <= 11 THEN 'ch_gen34_u4a1' ELSE 'ch_gen34_u4a2' END AS new_id
FROM chapters c
WHERE c.id GLOB 'ch_gen34_[0-9][0-9]';

UPDATE topics
SET chapter_id = (SELECT new_id FROM gen_aos_map m WHERE m.old_id = topics.chapter_id),
    position = (SELECT m.n FROM gen_aos_map m WHERE m.old_id = topics.chapter_id) * 100 + position,
    code = 'T' || ((SELECT m.n FROM gen_aos_map m WHERE m.old_id = topics.chapter_id) * 100 + position),
    updated_at = unixepoch() * 1000
WHERE chapter_id IN (SELECT old_id FROM gen_aos_map);

-- Teacher settings: one row per class and new chapter, open if any old one was open.
INSERT OR IGNORE INTO chapter_access (id, class_id, chapter_id, access, opens_at, closes_at, set_by)
SELECT 'ca_' || lower(hex(randomblob(8))), a.class_id, m.new_id,
  CASE WHEN max(a.access = 'open') THEN 'open' ELSE 'locked' END, NULL, NULL, max(a.set_by)
FROM chapter_access a JOIN gen_aos_map m ON m.old_id = a.chapter_id
GROUP BY a.class_id, m.new_id;

INSERT OR IGNORE INTO student_access_overrides (id, class_id, student_id, chapter_id, access, reason, expires_at, created_by)
SELECT 'sao_' || lower(hex(randomblob(8))), o.class_id, o.student_id, m.new_id, max(o.access), max(o.reason), max(o.expires_at), max(o.created_by)
FROM student_access_overrides o JOIN gen_aos_map m ON m.old_id = o.chapter_id
GROUP BY o.class_id, o.student_id, m.new_id;

-- The old chapters are empty now (their access rows go with them).
DELETE FROM chapters WHERE id IN (SELECT old_id FROM gen_aos_map);

UPDATE chapters SET position = position - 100 WHERE id IN ('ch_gen34_u3a1', 'ch_gen34_u3a2', 'ch_gen34_u4a1', 'ch_gen34_u4a2');

DROP TABLE gen_aos_map;
