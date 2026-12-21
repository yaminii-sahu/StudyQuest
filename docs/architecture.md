# Architecture Notes

## Data Model (SQLite)

Foreign keys (`PRAGMA foreign_keys = ON`) and WAL journaling are enabled on startup.

- `subjects(id, name, exam_date)`
- `topics(id, subject_id, title, estimated_minutes, remaining_minutes, difficulty, status)`
- `availability(date, minutes)` — per-date capacity overrides
- `allocations(id, topic_id, date, minutes)` — `UNIQUE(topic_id, date)` prevents duplicate blocks
- `sessions(id, topic_id, started_at, ended_at, minutes)` — immutable completed session history
- `settings(key, value)` — stores `default_daily_minutes`

## Pure Scheduler (`shared/scheduler.ts`)

`generateSchedule()` has zero I/O side effects so it is trivially unit-testable:

1. Filters out topics with `status === 'completed'` or `remaining_minutes <= 0`.
2. Sorts pending topics by:
   - `exam_date` ascending (earliest deadline first)
   - `difficulty` descending (hardest first within same deadline)
   - `id` ascending (stable tie-breaker)
3. Computes `lastStudyDate = exam_date - 1 day` (when `excludeExamDay` is `true`, the default).
4. If `lastStudyDate < fromDate`, flags the topic in `backlog` with `reason: 'overdue'` and never silently schedules it after the exam.
5. Allocates available minutes day-by-day starting from `fromDate`, splitting long topics across days while strictly obeying each day's capacity.
6. Any remaining minutes that do not fit before `lastStudyDate` go into `backlog` with `reason: 'insufficient_capacity'`.

## Transactional Replanning

- `POST /api/plan/preview` computes the proposed schedule and diff (`buildReplanSummary`) without writing to SQLite.
- `POST /api/plan/commit` runs inside `BEGIN IMMEDIATE ... COMMIT`: it deletes only future allocations (`date >= from_date`), inserts the newly computed allocations, and leaves all past days and `sessions` untouched.
