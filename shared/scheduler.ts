import type {
  AllocationDiffChange,
  BacklogItem,
  DaySummary,
  ProposedAllocation,
  ReplanSummary,
  SchedulerResult,
  SchedulerTopicInput,
} from './types.ts';
import {
  addDaysIso,
  diffDaysIso,
  isNonNegativeInteger,
  isValidIsoDate,
} from './validation.ts';

export interface ScheduleInput {
  /** First date eligible for scheduling (YYYY-MM-DD). Typically today, or tomorrow on a missed-day replan. */
  fromDate: string;
  /** Default daily study capacity in minutes (used when no per-date override exists). */
  defaultDailyMinutes: number;
  /** Optional per-date capacity overrides: map of YYYY-MM-DD -> non-negative integer minutes. */
  availabilityByDate?: Record<string, number>;
  /** All topics (completed topics are ignored automatically). */
  topics: SchedulerTopicInput[];
  /** Exclude exam day itself from study days (blueprint default: true). */
  excludeExamDay?: boolean;
}

/**
 * Pure, deterministic greedy scheduler per the StudyQuest blueprint:
 * - Only schedules incomplete topics with remaining_minutes > 0.
 * - Sorts by earliest deadline (exam_date ASC), then higher difficulty (DESC), then stable topic ID (ASC).
 * - Allocates from `fromDate` up to (and excluding by default) each topic's exam_date.
 * - Splits long topics across days and never exceeds a day's capacity.
 * - Flags overdue topics (no eligible days before exam_date) instead of silently scheduling after the exam.
 * - Records any unschedulable remainder in `backlog` with a clear warning.
 */
export function generateSchedule(input: ScheduleInput): SchedulerResult {
  const {
    fromDate,
    defaultDailyMinutes,
    availabilityByDate = {},
    topics,
    excludeExamDay = true,
  } = input;

  if (!isValidIsoDate(fromDate)) {
    throw new Error(`Invalid fromDate "${fromDate}". Expected YYYY-MM-DD.`);
  }
  if (!isNonNegativeInteger(defaultDailyMinutes)) {
    throw new Error(
      `Invalid defaultDailyMinutes "${defaultDailyMinutes}". Expected a non-negative integer.`,
    );
  }
  for (const [date, mins] of Object.entries(availabilityByDate)) {
    if (!isValidIsoDate(date)) {
      throw new Error(`Invalid availability date "${date}". Expected YYYY-MM-DD.`);
    }
    if (!isNonNegativeInteger(mins)) {
      throw new Error(
        `Invalid availability minutes "${mins}" for date ${date}. Expected a non-negative integer.`,
      );
    }
  }

  // Filter out completed topics and zero-remaining topics.
  const pendingTopics = topics
    .filter((t) => t.status !== 'completed' && t.remaining_minutes > 0)
    .slice();

  // Validate pending topics.
  for (const topic of pendingTopics) {
    if (!isValidIsoDate(topic.exam_date)) {
      throw new Error(
        `Invalid exam_date "${topic.exam_date}" for topic "${topic.title}". Expected YYYY-MM-DD.`,
      );
    }
    if (!isNonNegativeInteger(topic.remaining_minutes)) {
      throw new Error(
        `Invalid remaining_minutes "${topic.remaining_minutes}" for topic "${topic.title}".`,
      );
    }
  }

  // Sort: earliest deadline ASC, higher difficulty DESC, stable topic ID ASC.
  pendingTopics.sort((a, b) => {
    if (a.exam_date !== b.exam_date) {
      return a.exam_date < b.exam_date ? -1 : 1;
    }
    if (a.difficulty !== b.difficulty) {
      return b.difficulty - a.difficulty;
    }
    return a.id - b.id;
  });

  const getCapacity = (date: string): number => {
    if (Object.prototype.hasOwnProperty.call(availabilityByDate, date)) {
      return availabilityByDate[date];
    }
    return defaultDailyMinutes;
  };

  // Track remaining capacity per day.
  const usedByDate = new Map<string, number>();
  const allocations: ProposedAllocation[] = [];
  const backlog: BacklogItem[] = [];
  const warnings: string[] = [];

  let latestExamDate = fromDate;
  for (const topic of pendingTopics) {
    if (topic.exam_date > latestExamDate) {
      latestExamDate = topic.exam_date;
    }

    const lastStudyDate = excludeExamDay
      ? addDaysIso(topic.exam_date, -1)
      : topic.exam_date;

    // Overdue: deadline has already passed or exam is today (when exam day is excluded).
    if (lastStudyDate < fromDate) {
      const msg = excludeExamDay
        ? `"${topic.title}" (${topic.subject_name}) is due on ${topic.exam_date} with no study days left before the exam. Update its exam date to reschedule.`
        : `"${topic.title}" (${topic.subject_name}) exam date ${topic.exam_date} has already passed. Update its exam date to reschedule.`;
      backlog.push({
        topic_id: topic.id,
        subject_id: topic.subject_id,
        topic_title: topic.title,
        subject_name: topic.subject_name,
        exam_date: topic.exam_date,
        difficulty: topic.difficulty,
        unscheduled_minutes: topic.remaining_minutes,
        reason: 'overdue',
        message: msg,
      });
      continue;
    }

    let remaining = topic.remaining_minutes;
    let cursor = fromDate;
    while (remaining > 0 && cursor <= lastStudyDate) {
      const cap = getCapacity(cursor);
      const used = usedByDate.get(cursor) ?? 0;
      const free = Math.max(0, cap - used);
      if (free > 0) {
        const chunk = Math.min(remaining, free);
        allocations.push({
          topic_id: topic.id,
          subject_id: topic.subject_id,
          topic_title: topic.title,
          subject_name: topic.subject_name,
          date: cursor,
          minutes: chunk,
          difficulty: topic.difficulty,
          exam_date: topic.exam_date,
        });
        usedByDate.set(cursor, used + chunk);
        remaining -= chunk;
      }
      cursor = addDaysIso(cursor, 1);
    }

    if (remaining > 0) {
      backlog.push({
        topic_id: topic.id,
        subject_id: topic.subject_id,
        topic_title: topic.title,
        subject_name: topic.subject_name,
        exam_date: topic.exam_date,
        difficulty: topic.difficulty,
        unscheduled_minutes: remaining,
        reason: 'insufficient_capacity',
        message: `${remaining} min of "${topic.title}" (${topic.subject_name}) could not fit before ${topic.exam_date}.`,
      });
    }
  }

  const overdueCount = backlog.filter((b) => b.reason === 'overdue').length;
  const overflowCount = backlog.filter(
    (b) => b.reason === 'insufficient_capacity',
  ).length;
  if (overdueCount > 0) {
    warnings.push(
      `${overdueCount} overdue topic${overdueCount === 1 ? '' : 's'} flagged. Update the exam date rather than silently scheduling past the deadline.`,
    );
  }
  if (overflowCount > 0) {
    const totalOverflow = backlog
      .filter((b) => b.reason === 'insufficient_capacity')
      .reduce((acc, b) => acc + b.unscheduled_minutes, 0);
    warnings.push(
      `${totalOverflow} min across ${overflowCount} topic${overflowCount === 1 ? '' : 's'} did not fit before the exam deadline.`,
    );
  }

  // Build day summary range from fromDate up to max(latestExamDate, fromDate + 6 days)
  const minEnd = addDaysIso(fromDate, 6);
  const endDate = latestExamDate > minEnd ? latestExamDate : minEnd;
  const totalDays = Math.min(Math.max(diffDaysIso(fromDate, endDate), 0), 120);
  const days: DaySummary[] = [];
  for (let i = 0; i <= totalDays; i++) {
    const date = addDaysIso(fromDate, i);
    const capacity = getCapacity(date);
    const allocated = usedByDate.get(date) ?? 0;
    days.push({
      date,
      capacity,
      allocated,
      remaining_capacity: Math.max(0, capacity - allocated),
      is_past: false,
    });
  }

  return {
    from_date: fromDate,
    allocations,
    backlog,
    warnings,
    days,
  };
}

export interface DiffableAllocation {
  topic_id: number;
  topic_title: string;
  subject_name: string;
  date: string;
  minutes: number;
}

/**
 * Computes a clean before/after diff between existing future allocations and proposed future allocations.
 */
export function buildReplanSummary(
  fromDate: string,
  unchangedPastCount: number,
  beforeFuture: DiffableAllocation[],
  afterFuture: DiffableAllocation[],
  backlog: BacklogItem[],
): ReplanSummary {
  const keyOf = (a: DiffableAllocation) => `${a.date}::${a.topic_id}`;
  const beforeMap = new Map<string, DiffableAllocation>();
  for (const item of beforeFuture) {
    const k = keyOf(item);
    const prev = beforeMap.get(k);
    if (prev) {
      beforeMap.set(k, { ...prev, minutes: prev.minutes + item.minutes });
    } else {
      beforeMap.set(k, { ...item });
    }
  }
  const afterMap = new Map<string, DiffableAllocation>();
  for (const item of afterFuture) {
    const k = keyOf(item);
    const prev = afterMap.get(k);
    if (prev) {
      afterMap.set(k, { ...prev, minutes: prev.minutes + item.minutes });
    } else {
      afterMap.set(k, { ...item });
    }
  }

  const allKeys = Array.from(
    new Set([...beforeMap.keys(), ...afterMap.keys()]),
  ).sort();

  const added: AllocationDiffChange[] = [];
  const removed: AllocationDiffChange[] = [];
  const updated: AllocationDiffChange[] = [];

  for (const k of allKeys) {
    const b = beforeMap.get(k);
    const a = afterMap.get(k);
    if (!b && a) {
      added.push({
        topic_id: a.topic_id,
        topic_title: a.topic_title,
        subject_name: a.subject_name,
        date: a.date,
        before_minutes: 0,
        after_minutes: a.minutes,
      });
    } else if (b && !a) {
      removed.push({
        topic_id: b.topic_id,
        topic_title: b.topic_title,
        subject_name: b.subject_name,
        date: b.date,
        before_minutes: b.minutes,
        after_minutes: 0,
      });
    } else if (b && a && b.minutes !== a.minutes) {
      updated.push({
        topic_id: a.topic_id,
        topic_title: a.topic_title,
        subject_name: a.subject_name,
        date: a.date,
        before_minutes: b.minutes,
        after_minutes: a.minutes,
      });
    }
  }

  return {
    from_date: fromDate,
    unchanged_past_allocations: unchangedPastCount,
    added_allocations: added,
    removed_allocations: removed,
    updated_allocations: updated,
    total_before_minutes: beforeFuture.reduce((s, a) => s + a.minutes, 0),
    total_after_minutes: afterFuture.reduce((s, a) => s + a.minutes, 0),
    overdue_count: backlog.filter((b) => b.reason === 'overdue').length,
    backlog_minutes: backlog.reduce((s, b) => s + b.unscheduled_minutes, 0),
  };
}
