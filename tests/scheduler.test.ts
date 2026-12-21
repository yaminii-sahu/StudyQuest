import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildReplanSummary,
  generateSchedule,
} from '../shared/scheduler.ts';
import type { SchedulerTopicInput } from '../shared/types.ts';

function topic(overrides: Partial<SchedulerTopicInput> & Pick<SchedulerTopicInput, 'id' | 'title'>): SchedulerTopicInput {
  return {
    subject_id: 1,
    subject_name: 'General',
    exam_date: '2026-10-16',
    remaining_minutes: 60,
    difficulty: 2,
    status: 'todo',
    ...overrides,
  };
}

describe('StudyQuest pure scheduler', () => {
  it('reproduces Section 12 demo scenario exactly (and missed Monday replan)', () => {
    const mon = '2026-10-12'; // Monday
    const tue = '2026-10-13'; // Tuesday
    const wed = '2026-10-14'; // Wednesday
    const thu = '2026-10-15'; // Thursday
    const fri = '2026-10-16'; // Friday (Math exam)
    const sat = '2026-10-17'; // Saturday (Physics exam)

    const topics: SchedulerTopicInput[] = [
      topic({
        id: 1,
        subject_id: 1,
        subject_name: 'Math',
        title: 'Math Revision',
        exam_date: fri,
        remaining_minutes: 90,
        difficulty: 2,
      }),
      topic({
        id: 2,
        subject_id: 2,
        subject_name: 'Physics',
        title: 'Physics Revision',
        exam_date: sat,
        remaining_minutes: 60,
        difficulty: 2,
      }),
    ];

    const initial = generateSchedule({
      fromDate: mon,
      defaultDailyMinutes: 60,
      topics,
    });

    assert.equal(initial.backlog.length, 0);
    assert.deepEqual(
      initial.allocations.map((a) => ({
        date: a.date,
        subject: a.subject_name,
        minutes: a.minutes,
      })),
      [
        { date: mon, subject: 'Math', minutes: 60 },
        { date: tue, subject: 'Math', minutes: 30 },
        { date: tue, subject: 'Physics', minutes: 30 },
        { date: wed, subject: 'Physics', minutes: 30 },
      ],
    );

    // Miss Monday -> replan from Tuesday
    const replanned = generateSchedule({
      fromDate: tue,
      defaultDailyMinutes: 60,
      topics,
    });

    assert.equal(replanned.backlog.length, 0);
    assert.deepEqual(
      replanned.allocations.map((a) => ({
        date: a.date,
        subject: a.subject_name,
        minutes: a.minutes,
      })),
      [
        { date: tue, subject: 'Math', minutes: 60 },
        { date: wed, subject: 'Math', minutes: 30 },
        { date: wed, subject: 'Physics', minutes: 30 },
        { date: thu, subject: 'Physics', minutes: 30 },
      ],
    );
  });

  it('never exceeds daily capacity and splits long topics across days', () => {
    const result = generateSchedule({
      fromDate: '2026-10-12',
      defaultDailyMinutes: 50,
      topics: [
        topic({ id: 1, title: 'Long Topic', exam_date: '2026-10-16', remaining_minutes: 130 }),
      ],
    });

    assert.equal(result.backlog.length, 0);
    assert.deepEqual(
      result.allocations.map((a) => ({ date: a.date, minutes: a.minutes })),
      [
        { date: '2026-10-12', minutes: 50 },
        { date: '2026-10-13', minutes: 50 },
        { date: '2026-10-14', minutes: 30 },
      ],
    );
    for (const day of result.days) {
      assert.ok(day.allocated <= day.capacity);
    }
  });

  it('handles zero capacity by placing work in backlog without exceeding 0', () => {
    const result = generateSchedule({
      fromDate: '2026-10-12',
      defaultDailyMinutes: 0,
      topics: [
        topic({ id: 1, title: 'Calculus', exam_date: '2026-10-15', remaining_minutes: 60 }),
      ],
    });

    assert.equal(result.allocations.length, 0);
    assert.equal(result.backlog.length, 1);
    assert.equal(result.backlog[0].unscheduled_minutes, 60);
    assert.equal(result.backlog[0].reason, 'insufficient_capacity');
    assert.ok(result.warnings.length > 0);
  });

  it('excludes exam day by default and flags same-day exams as overdue', () => {
    const result = generateSchedule({
      fromDate: '2026-10-12',
      defaultDailyMinutes: 120,
      topics: [
        topic({ id: 1, title: 'Same Day Exam', exam_date: '2026-10-12', remaining_minutes: 40 }),
        topic({ id: 2, title: 'Tomorrow Exam', exam_date: '2026-10-13', remaining_minutes: 40 }),
      ],
    });

    assert.equal(result.allocations.length, 1);
    assert.equal(result.allocations[0].topic_id, 2);
    assert.equal(result.allocations[0].date, '2026-10-12');
    assert.ok(result.allocations.every((a) => a.date < a.exam_date));

    assert.equal(result.backlog.length, 1);
    assert.equal(result.backlog[0].topic_id, 1);
    assert.equal(result.backlog[0].reason, 'overdue');
  });

  it('breaks ties by higher difficulty first, then stable topic ID ascending', () => {
    const result = generateSchedule({
      fromDate: '2026-10-12',
      defaultDailyMinutes: 30,
      topics: [
        topic({ id: 10, title: 'Easy B', exam_date: '2026-10-16', remaining_minutes: 30, difficulty: 1 }),
        topic({ id: 5, title: 'Hard B', exam_date: '2026-10-16', remaining_minutes: 30, difficulty: 3 }),
        topic({ id: 2, title: 'Hard A', exam_date: '2026-10-16', remaining_minutes: 30, difficulty: 3 }),
        topic({ id: 7, title: 'Medium A', exam_date: '2026-10-16', remaining_minutes: 30, difficulty: 2 }),
      ],
    });

    assert.deepEqual(
      result.allocations.map((a) => a.topic_id),
      [2, 5, 7, 10],
    );
  });

  it('never reschedules completed topics or zero-remaining topics', () => {
    const result = generateSchedule({
      fromDate: '2026-10-12',
      defaultDailyMinutes: 60,
      topics: [
        topic({ id: 1, title: 'Done', status: 'completed', remaining_minutes: 45 }),
        topic({ id: 2, title: 'Zero Left', status: 'in_progress', remaining_minutes: 0 }),
        topic({ id: 3, title: 'Active', status: 'todo', remaining_minutes: 30 }),
      ],
    });

    assert.deepEqual(
      result.allocations.map((a) => a.topic_id),
      [3],
    );
    assert.equal(result.backlog.length, 0);
  });

  it('produces identical results across repeated replans and detects zero diff', () => {
    const topics = [
      topic({ id: 1, title: 'A', exam_date: '2026-10-15', remaining_minutes: 60, difficulty: 3 }),
      topic({ id: 2, title: 'B', exam_date: '2026-10-16', remaining_minutes: 45, difficulty: 2 }),
    ];

    const first = generateSchedule({ fromDate: '2026-10-12', defaultDailyMinutes: 60, topics });
    const second = generateSchedule({ fromDate: '2026-10-12', defaultDailyMinutes: 60, topics });
    assert.deepEqual(first.allocations, second.allocations);
    assert.deepEqual(first.backlog, second.backlog);

    const diff = buildReplanSummary(
      '2026-10-12',
      0,
      first.allocations,
      second.allocations,
      second.backlog,
    );
    assert.equal(diff.added_allocations.length, 0);
    assert.equal(diff.removed_allocations.length, 0);
    assert.equal(diff.updated_allocations.length, 0);
  });

  it('respects per-date availability overrides', () => {
    const result = generateSchedule({
      fromDate: '2026-10-12',
      defaultDailyMinutes: 60,
      availabilityByDate: {
        '2026-10-12': 0,
        '2026-10-13': 30,
      },
      topics: [
        topic({ id: 1, title: 'Override Test', exam_date: '2026-10-16', remaining_minutes: 90 }),
      ],
    });

    assert.deepEqual(
      result.allocations.map((a) => ({ date: a.date, minutes: a.minutes })),
      [
        { date: '2026-10-13', minutes: 30 },
        { date: '2026-10-14', minutes: 60 },
      ],
    );
  });

  it('throws on invalid dates or negative capacity', () => {
    assert.throws(() =>
      generateSchedule({ fromDate: '2026-02-30', defaultDailyMinutes: 60, topics: [] }),
    );
    assert.throws(() =>
      generateSchedule({ fromDate: '2026-10-12', defaultDailyMinutes: -10, topics: [] }),
    );
  });
});
