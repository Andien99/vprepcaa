-- Migration 0011: how the state answered each multiple-choice option
--
-- The VCAA examiners' report for each year gives the percentage of students who chose
-- each option (A-E) of a multiple-choice question. The practice screen shows that split
-- behind the options once a student has checked their answer.
--
-- JSON object, e.g. {"A":12,"B":8,"C":63,"D":10,"E":7}. NULL where the report has no split.
ALTER TABLE questions ADD COLUMN option_pcts TEXT CHECK (option_pcts IS NULL OR json_valid(option_pcts));
