-- Phase 2 & Phase 3: Server-side timers (Quiz 20s/30s/40s & Real-world activity)
-- + Flexible stop transitions (PARTIAL / MISSED / RECOVERED / EXEMPTED) + Optional real-world tasks

ALTER TABLE journey_task_progress
    ADD COLUMN IF NOT EXISTS question_started_at TIMESTAMP,
    ADD COLUMN IF NOT EXISTS activity_started_at TIMESTAMP;

ALTER TABLE journey_destination_progress
    ADD COLUMN IF NOT EXISTS checked_in_late BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS recovery_reason VARCHAR(200);

ALTER TABLE tour_stop_questions
    ADD COLUMN IF NOT EXISTS time_limit_seconds INTEGER;

ALTER TABLE tour_stop_experiences
    ADD COLUMN IF NOT EXISTS required BOOLEAN NOT NULL DEFAULT FALSE;
