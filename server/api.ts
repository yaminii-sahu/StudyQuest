import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import {
  buildReplanSummary,
  generateSchedule,
} from '../shared/scheduler.ts';
import type {
  Allocation,
  BacklogItem,
  DaySummary,
  Difficulty,
  PlanPreviewResponse,
  PlanResponse,
  ProgressResponse,
  SchedulerTopicInput,
  StudySession,
  Subject,
  SubjectProgress,
  SubjectWithTopics,
  Topic,
  TopicStatus,
} from '../shared/types.ts';
import {
  addDaysIso,
  diffDaysIso,
  getLocalTodayIso,
  isNonEmptyString,
  isNonNegativeInteger,
  isPositiveInteger,
  isValidDifficulty,
  isValidIsoDate,
  isValidIsoTimestamp,
  isValidTopicStatus,
} from '../shared/validation.ts';
import {
  getAvailabilityMap,
  getDefaultDailyMinutes,
  runInTransaction,
  setDefaultDailyMinutes,
} from './db.ts';
import { loadSampleDataset, resetDatabase } from './sampleData.ts';

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 1_048_576) {
      throw new HttpError(413, 'Request body too large.');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new HttpError(400, 'Request body must be a JSON object.');
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'Invalid JSON body.');
  }
}

function parseId(raw: string): number {
  if (!/^\d+$/.test(raw)) {
    throw new HttpError(400, `Invalid ID "${raw}". Expected a positive integer.`);
  }
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new HttpError(400, `Invalid ID "${raw}". Expected a positive integer.`);
  }
  return id;
}

function getAllTopicInputs(db: DatabaseSync): SchedulerTopicInput[] {
  const rows = db
    .prepare(
      `SELECT t.id, t.subject_id, t.title, s.name AS subject_name, s.exam_date,
              t.remaining_minutes, t.difficulty, t.status
       FROM topics t
       JOIN subjects s ON s.id = t.subject_id
       ORDER BY t.id ASC`,
    )
    .all() as unknown as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: Number(r.id),
    subject_id: Number(r.subject_id),
    title: String(r.title),
    subject_name: String(r.subject_name),
    exam_date: String(r.exam_date),
    remaining_minutes: Number(r.remaining_minutes),
    difficulty: Number(r.difficulty) as Difficulty,
    status: String(r.status) as TopicStatus,
  }));
}

function computeCurrentBacklog(
  db: DatabaseSync,
  today: string,
): BacklogItem[] {
  const topics = getAllTopicInputs(db);
  const allocRows = db
    .prepare(
      `SELECT topic_id, SUM(minutes) AS scheduled_minutes
       FROM allocations
       WHERE date >= ?
       GROUP BY topic_id`,
    )
    .all(today) as Array<{ topic_id: number; scheduled_minutes: number }>;

  const scheduledMap = new Map<number, number>();
  for (const row of allocRows) {
    scheduledMap.set(Number(row.topic_id), Number(row.scheduled_minutes));
  }

  const backlog: BacklogItem[] = [];
  for (const t of topics) {
    if (t.status === 'completed' || t.remaining_minutes <= 0) continue;
    const scheduled = scheduledMap.get(t.id) ?? 0;
    const unscheduled = Math.max(0, t.remaining_minutes - scheduled);
    if (unscheduled > 0) {
      const overdue = addDaysIso(t.exam_date, -1) < today;
      backlog.push({
        topic_id: t.id,
        subject_id: t.subject_id,
        topic_title: t.title,
        subject_name: t.subject_name,
        exam_date: t.exam_date,
        difficulty: t.difficulty,
        unscheduled_minutes: unscheduled,
        reason: overdue ? 'overdue' : 'insufficient_capacity',
        message: overdue
          ? `"${t.title}" (${t.subject_name}) is due on ${t.exam_date} with no study days left before the exam. Update its exam date to reschedule.`
          : `${unscheduled} min of "${t.title}" (${t.subject_name}) is not currently scheduled before ${t.exam_date}.`,
      });
    }
  }
  return backlog;
}

function buildPlanResponse(db: DatabaseSync, today: string): PlanResponse {
  const defaultDailyMinutes = getDefaultDailyMinutes(db);
  const availabilityByDate = getAvailabilityMap(db);
  const overrides = Object.entries(availabilityByDate).map(([date, minutes]) => ({
    date,
    minutes,
  }));

  const allocRows = db
    .prepare(
      `SELECT a.id, a.topic_id, a.date, a.minutes,
              t.title AS topic_title, t.subject_id, s.name AS subject_name,
              s.exam_date, t.difficulty, t.status AS topic_status, t.remaining_minutes
       FROM allocations a
       JOIN topics t ON t.id = a.topic_id
       JOIN subjects s ON s.id = t.subject_id
       ORDER BY a.date ASC, s.exam_date ASC, t.difficulty DESC, t.id ASC`,
    )
    .all() as unknown as PlanResponse['allocations'];

  const allocatedByDate = new Map<string, number>();
  let minDate = today;
  let maxDate = addDaysIso(today, 6);

  for (const a of allocRows) {
    allocatedByDate.set(a.date, (allocatedByDate.get(a.date) ?? 0) + a.minutes);
    if (a.date < minDate) minDate = a.date;
    if (a.date > maxDate) maxDate = a.date;
  }

  const subjects = db
    .prepare('SELECT exam_date FROM subjects')
    .all() as Array<{ exam_date: string }>;
  for (const s of subjects) {
    if (s.exam_date > maxDate) maxDate = s.exam_date;
  }

  const totalDays = Math.min(Math.max(diffDaysIso(minDate, maxDate), 0), 120);
  const days: DaySummary[] = [];
  for (let i = 0; i <= totalDays; i++) {
    const date = addDaysIso(minDate, i);
    const capacity = Object.prototype.hasOwnProperty.call(availabilityByDate, date)
      ? availabilityByDate[date]
      : defaultDailyMinutes;
    const allocated = allocatedByDate.get(date) ?? 0;
    days.push({
      date,
      capacity,
      allocated,
      remaining_capacity: Math.max(0, capacity - allocated),
      is_past: date < today,
    });
  }

  const backlog = computeCurrentBacklog(db, today);

  return {
    today,
    default_daily_minutes: defaultDailyMinutes,
    overrides,
    allocations: allocRows,
    days,
    backlog,
  };
}

function buildPlanPreview(
  db: DatabaseSync,
  fromDate: string,
  excludeExamDay: boolean,
): PlanPreviewResponse {
  const defaultDailyMinutes = getDefaultDailyMinutes(db);
  const availabilityByDate = getAvailabilityMap(db);
  const topics = getAllTopicInputs(db);

  const schedule = generateSchedule({
    fromDate,
    defaultDailyMinutes,
    availabilityByDate,
    topics,
    excludeExamDay,
  });

  const existingPastCountRow = db
    .prepare('SELECT COUNT(*) AS count FROM allocations WHERE date < ?')
    .get(fromDate) as { count: number };

  const existingFutureRows = db
    .prepare(
      `SELECT a.topic_id, t.title AS topic_title, s.name AS subject_name, a.date, a.minutes
       FROM allocations a
       JOIN topics t ON t.id = a.topic_id
       JOIN subjects s ON s.id = t.subject_id
       WHERE a.date >= ?
       ORDER BY a.date ASC, a.topic_id ASC`,
    )
    .all(fromDate) as Array<{
    topic_id: number;
    topic_title: string;
    subject_name: string;
    date: string;
    minutes: number;
  }>;

  const summary = buildReplanSummary(
    fromDate,
    Number(existingPastCountRow.count),
    existingFutureRows,
    schedule.allocations,
    schedule.backlog,
  );

  return {
    from_date: fromDate,
    proposed_allocations: schedule.allocations,
    backlog: schedule.backlog,
    warnings: schedule.warnings,
    days: schedule.days,
    summary,
  };
}

function buildProgressResponse(db: DatabaseSync, today: string): ProgressResponse {
  const subjects = db
    .prepare('SELECT id, name, exam_date FROM subjects ORDER BY exam_date ASC, id ASC')
    .all() as unknown as Subject[];

  const topics = db
    .prepare(
      `SELECT id, subject_id, title, estimated_minutes, remaining_minutes, difficulty, status
       FROM topics ORDER BY id ASC`,
    )
    .all() as unknown as Topic[];

  const loggedRows = db
    .prepare('SELECT topic_id, SUM(minutes) AS logged_minutes FROM sessions GROUP BY topic_id')
    .all() as Array<{ topic_id: number; logged_minutes: number }>;
  const loggedByTopic = new Map<number, number>();
  for (const r of loggedRows) {
    loggedByTopic.set(Number(r.topic_id), Number(r.logged_minutes));
  }

  let totalEstimated = 0;
  let totalRemaining = 0;
  let totalLogged = 0;
  let totalCompletedTopics = 0;

  const subjectProgress: SubjectProgress[] = subjects.map((subject) => {
    const subjectTopics = topics.filter((t) => t.subject_id === subject.id);
    const est = subjectTopics.reduce((s, t) => s + t.estimated_minutes, 0);
    const rem = subjectTopics.reduce(
      (s, t) => s + (t.status === 'completed' ? 0 : t.remaining_minutes),
      0,
    );
    const completedMins = Math.max(0, est - rem);
    const logged = subjectTopics.reduce((s, t) => s + (loggedByTopic.get(t.id) ?? 0), 0);
    const completedCount = subjectTopics.filter((t) => t.status === 'completed').length;

    totalEstimated += est;
    totalRemaining += rem;
    totalLogged += logged;
    totalCompletedTopics += completedCount;

    const pct = est > 0 ? Math.round((completedMins / est) * 100) : 0;

    return {
      subject_id: subject.id,
      subject_name: subject.name,
      exam_date: subject.exam_date,
      days_until_exam: diffDaysIso(today, subject.exam_date),
      total_topics: subjectTopics.length,
      completed_topics: completedCount,
      estimated_minutes: est,
      remaining_minutes: rem,
      completed_minutes: completedMins,
      logged_minutes: logged,
      completion_percent: Math.min(100, Math.max(0, pct)),
    };
  });

  const recentSessions = db
    .prepare(
      `SELECT se.id, se.topic_id, t.title AS topic_title, s.name AS subject_name,
              se.started_at, se.ended_at, se.minutes
       FROM sessions se
       JOIN topics t ON t.id = se.topic_id
       JOIN subjects s ON s.id = t.subject_id
       ORDER BY se.id DESC
       LIMIT 15`,
    )
    .all() as unknown as StudySession[];

  const totalCompletedMins = Math.max(0, totalEstimated - totalRemaining);
  const overallPct =
    totalEstimated > 0 ? Math.round((totalCompletedMins / totalEstimated) * 100) : 0;

  return {
    today,
    total_subjects: subjects.length,
    total_topics: topics.length,
    completed_topics: totalCompletedTopics,
    total_estimated_minutes: totalEstimated,
    total_remaining_minutes: totalRemaining,
    total_logged_minutes: totalLogged,
    completion_percent: Math.min(100, Math.max(0, overallPct)),
    subjects: subjectProgress,
    backlog: computeCurrentBacklog(db, today),
    recent_sessions: recentSessions,
  };
}

export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  db: DatabaseSync,
  url: URL,
): Promise<boolean> {
  const method = (req.method ?? 'GET').toUpperCase();
  const rawPath = url.pathname;

  // Support both /api/* and bare paths (e.g. /subjects) so the API matches the blueprint directly.
  const isApiPrefix = rawPath.startsWith('/api/');
  const path = isApiPrefix ? rawPath.slice(4) : rawPath;
  const knownPrefixes = [
    '/health',
    '/subjects',
    '/topics',
    '/availability',
    '/plan',
    '/sessions',
    '/progress',
    '/sample-data',
    '/reset',
  ];
  const isKnownRoute = knownPrefixes.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
  if (!isApiPrefix && !isKnownRoute) {
    return false;
  }

  const today = url.searchParams.get('today');
  const activeToday = today && isValidIsoDate(today) ? today : getLocalTodayIso();

  try {
    // Health
    if (method === 'GET' && path === '/health') {
      sendJson(res, 200, { status: 'ok', today: activeToday });
      return true;
    }

    // Subjects: GET /subjects
    if (method === 'GET' && path === '/subjects') {
      const subjects = db
        .prepare('SELECT id, name, exam_date FROM subjects ORDER BY exam_date ASC, id ASC')
        .all() as unknown as Subject[];
      const topics = db
        .prepare(
          `SELECT id, subject_id, title, estimated_minutes, remaining_minutes, difficulty, status
           FROM topics ORDER BY id ASC`,
        )
        .all() as unknown as Topic[];
      const result: SubjectWithTopics[] = subjects.map((s) => ({
        ...s,
        topics: topics.filter((t) => t.subject_id === s.id),
      }));
      sendJson(res, 200, result);
      return true;
    }

    // Subjects: POST /subjects
    if (method === 'POST' && path === '/subjects') {
      const body = await readJsonBody(req);
      if (!isNonEmptyString(body.name)) {
        throw new HttpError(400, 'Subject name is required.');
      }
      if (!isValidIsoDate(body.exam_date)) {
        throw new HttpError(400, 'exam_date must be a valid YYYY-MM-DD date.');
      }
      const name = body.name.trim();
      const info = db
        .prepare('INSERT INTO subjects (name, exam_date) VALUES (?, ?)')
        .run(name, body.exam_date);
      const created: SubjectWithTopics = {
        id: Number(info.lastInsertRowid),
        name,
        exam_date: body.exam_date,
        topics: [],
      };
      sendJson(res, 201, created);
      return true;
    }

    // Subjects: PATCH /subjects/:id
    const subjectMatch = path.match(/^\/subjects\/([^/]+)$/);
    if (subjectMatch && method === 'PATCH') {
      const id = parseId(subjectMatch[1]);
      const existing = db
        .prepare('SELECT id, name, exam_date FROM subjects WHERE id = ?')
        .get(id) as unknown as Subject | undefined;
      if (!existing) {
        throw new HttpError(404, `Subject ${id} not found.`);
      }
      const body = await readJsonBody(req);
      const nextName = body.name !== undefined ? body.name : existing.name;
      const nextExamDate =
        body.exam_date !== undefined ? body.exam_date : existing.exam_date;

      if (!isNonEmptyString(nextName)) {
        throw new HttpError(400, 'Subject name cannot be empty.');
      }
      if (!isValidIsoDate(nextExamDate)) {
        throw new HttpError(400, 'exam_date must be a valid YYYY-MM-DD date.');
      }

      db.prepare('UPDATE subjects SET name = ?, exam_date = ? WHERE id = ?').run(
        nextName.trim(),
        nextExamDate,
        id,
      );
      sendJson(res, 200, {
        id,
        name: nextName.trim(),
        exam_date: nextExamDate,
      });
      return true;
    }

    // Subjects: DELETE /subjects/:id
    if (subjectMatch && method === 'DELETE') {
      const id = parseId(subjectMatch[1]);
      const info = db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
      if (info.changes === 0) {
        throw new HttpError(404, `Subject ${id} not found.`);
      }
      sendJson(res, 200, { deleted: true, id });
      return true;
    }

    // Topics: POST /topics
    if (method === 'POST' && path === '/topics') {
      const body = await readJsonBody(req);
      if (!isPositiveInteger(body.subject_id)) {
        throw new HttpError(400, 'subject_id must be a positive integer.');
      }
      const subject = db
        .prepare('SELECT id FROM subjects WHERE id = ?')
        .get(body.subject_id);
      if (!subject) {
        throw new HttpError(404, `Subject ${body.subject_id} not found.`);
      }
      if (!isNonEmptyString(body.title)) {
        throw new HttpError(400, 'Topic title is required.');
      }
      if (!isPositiveInteger(body.estimated_minutes)) {
        throw new HttpError(400, 'estimated_minutes must be a positive integer.');
      }
      const remaining =
        body.remaining_minutes !== undefined
          ? body.remaining_minutes
          : body.estimated_minutes;
      if (!isNonNegativeInteger(remaining)) {
        throw new HttpError(400, 'remaining_minutes must be a non-negative integer.');
      }
      if (!isValidDifficulty(body.difficulty)) {
        throw new HttpError(400, 'difficulty must be 1, 2, or 3.');
      }
      const status: TopicStatus =
        body.status !== undefined
          ? (() => {
              if (!isValidTopicStatus(body.status)) {
                throw new HttpError(
                  400,
                  "status must be 'todo', 'in_progress', or 'completed'.",
                );
              }
              return body.status;
            })()
          : remaining === 0
            ? 'completed'
            : 'todo';

      const finalRemaining = status === 'completed' ? 0 : remaining;

      const info = db
        .prepare(
          `INSERT INTO topics (subject_id, title, estimated_minutes, remaining_minutes, difficulty, status)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          body.subject_id,
          body.title.trim(),
          body.estimated_minutes,
          finalRemaining,
          body.difficulty,
          status,
        );
      const created: Topic = {
        id: Number(info.lastInsertRowid),
        subject_id: body.subject_id,
        title: body.title.trim(),
        estimated_minutes: body.estimated_minutes,
        remaining_minutes: finalRemaining,
        difficulty: body.difficulty,
        status,
      };
      sendJson(res, 201, created);
      return true;
    }

    // Topics: PATCH /topics/:id
    const topicMatch = path.match(/^\/topics\/([^/]+)$/);
    if (topicMatch && method === 'PATCH') {
      const id = parseId(topicMatch[1]);
      const existing = db
        .prepare(
          `SELECT id, subject_id, title, estimated_minutes, remaining_minutes, difficulty, status
           FROM topics WHERE id = ?`,
        )
        .get(id) as unknown as Topic | undefined;
      if (!existing) {
        throw new HttpError(404, `Topic ${id} not found.`);
      }
      const body = await readJsonBody(req);

      const nextTitle = body.title !== undefined ? body.title : existing.title;
      const nextEstimated =
        body.estimated_minutes !== undefined
          ? body.estimated_minutes
          : existing.estimated_minutes;
      let nextRemaining =
        body.remaining_minutes !== undefined
          ? body.remaining_minutes
          : existing.remaining_minutes;
      const nextDifficulty =
        body.difficulty !== undefined ? body.difficulty : existing.difficulty;
      let nextStatus = body.status !== undefined ? body.status : existing.status;

      if (!isNonEmptyString(nextTitle)) {
        throw new HttpError(400, 'Topic title cannot be empty.');
      }
      if (!isPositiveInteger(nextEstimated)) {
        throw new HttpError(400, 'estimated_minutes must be a positive integer.');
      }
      if (!isNonNegativeInteger(nextRemaining)) {
        throw new HttpError(400, 'remaining_minutes must be a non-negative integer.');
      }
      if (!isValidDifficulty(nextDifficulty)) {
        throw new HttpError(400, 'difficulty must be 1, 2, or 3.');
      }
      if (!isValidTopicStatus(nextStatus)) {
        throw new HttpError(
          400,
          "status must be 'todo', 'in_progress', or 'completed'.",
        );
      }

      if (body.status === 'completed' && body.remaining_minutes === undefined) {
        nextRemaining = 0;
      } else if (
        body.status !== undefined &&
        body.status !== 'completed' &&
        existing.status === 'completed' &&
        nextRemaining === 0 &&
        body.remaining_minutes === undefined
      ) {
        nextRemaining = nextEstimated;
      } else if (nextRemaining === 0 && body.status === undefined) {
        nextStatus = 'completed';
      }

      runInTransaction(db, () => {
        db.prepare(
          `UPDATE topics
           SET title = ?, estimated_minutes = ?, remaining_minutes = ?, difficulty = ?, status = ?
           WHERE id = ?`,
        ).run(
          nextTitle.trim(),
          nextEstimated,
          nextRemaining,
          nextDifficulty,
          nextStatus,
          id,
        );
        // Completed topics should not remain on future schedule days.
        if (nextStatus === 'completed') {
          db.prepare('DELETE FROM allocations WHERE topic_id = ? AND date >= ?').run(
            id,
            activeToday,
          );
        }
      });

      sendJson(res, 200, {
        id,
        subject_id: existing.subject_id,
        title: nextTitle.trim(),
        estimated_minutes: nextEstimated,
        remaining_minutes: nextRemaining,
        difficulty: nextDifficulty,
        status: nextStatus,
      });
      return true;
    }

    // Topics: DELETE /topics/:id
    if (topicMatch && method === 'DELETE') {
      const id = parseId(topicMatch[1]);
      const info = db.prepare('DELETE FROM topics WHERE id = ?').run(id);
      if (info.changes === 0) {
        throw new HttpError(404, `Topic ${id} not found.`);
      }
      sendJson(res, 200, { deleted: true, id });
      return true;
    }

    // Availability: GET /availability
    if (method === 'GET' && path === '/availability') {
      const defaultDailyMinutes = getDefaultDailyMinutes(db);
      const map = getAvailabilityMap(db);
      sendJson(res, 200, {
        default_daily_minutes: defaultDailyMinutes,
        overrides: Object.entries(map).map(([date, minutes]) => ({ date, minutes })),
      });
      return true;
    }

    // Availability: PUT /availability
    if (method === 'PUT' && path === '/availability') {
      const body = await readJsonBody(req);
      runInTransaction(db, () => {
        if (body.default_daily_minutes !== undefined) {
          if (!isNonNegativeInteger(body.default_daily_minutes)) {
            throw new HttpError(
              400,
              'default_daily_minutes must be a non-negative integer.',
            );
          }
          setDefaultDailyMinutes(db, body.default_daily_minutes);
        }
        if (body.overrides !== undefined) {
          if (!Array.isArray(body.overrides)) {
            throw new HttpError(400, 'overrides must be an array of { date, minutes }.');
          }
          for (const entry of body.overrides) {
            if (!entry || typeof entry !== 'object') {
              throw new HttpError(400, 'Each override must be an object.');
            }
            const { date, minutes } = entry as Record<string, unknown>;
            if (!isValidIsoDate(date)) {
              throw new HttpError(400, `Invalid override date "${String(date)}".`);
            }
            if (minutes === null) {
              db.prepare('DELETE FROM availability WHERE date = ?').run(date);
            } else {
              if (!isNonNegativeInteger(minutes)) {
                throw new HttpError(
                  400,
                  `Override minutes for ${date} must be a non-negative integer.`,
                );
              }
              db.prepare(
                `INSERT INTO availability (date, minutes) VALUES (?, ?)
                 ON CONFLICT(date) DO UPDATE SET minutes = excluded.minutes`,
              ).run(date, minutes);
            }
          }
        }
        // Also support single-date upsert { date, minutes }.
        if (body.date !== undefined) {
          if (!isValidIsoDate(body.date)) {
            throw new HttpError(400, `Invalid date "${String(body.date)}".`);
          }
          if (body.minutes === null) {
            db.prepare('DELETE FROM availability WHERE date = ?').run(body.date);
          } else {
            if (!isNonNegativeInteger(body.minutes)) {
              throw new HttpError(400, 'minutes must be a non-negative integer.');
            }
            db.prepare(
              `INSERT INTO availability (date, minutes) VALUES (?, ?)
               ON CONFLICT(date) DO UPDATE SET minutes = excluded.minutes`,
            ).run(body.date, body.minutes);
          }
        }
      });

      const map = getAvailabilityMap(db);
      sendJson(res, 200, {
        default_daily_minutes: getDefaultDailyMinutes(db),
        overrides: Object.entries(map).map(([date, minutes]) => ({ date, minutes })),
      });
      return true;
    }

    // Plan: GET /plan
    if (method === 'GET' && path === '/plan') {
      sendJson(res, 200, buildPlanResponse(db, activeToday));
      return true;
    }

    // Plan: POST /plan/preview
    if (method === 'POST' && path === '/plan/preview') {
      const body = await readJsonBody(req);
      const fromDate = body.from_date !== undefined ? body.from_date : activeToday;
      if (!isValidIsoDate(fromDate)) {
        throw new HttpError(400, 'from_date must be a valid YYYY-MM-DD date.');
      }
      const excludeExamDay =
        body.exclude_exam_day !== undefined ? Boolean(body.exclude_exam_day) : true;
      sendJson(res, 200, buildPlanPreview(db, fromDate, excludeExamDay));
      return true;
    }

    // Plan: POST /plan/commit
    if (method === 'POST' && path === '/plan/commit') {
      const body = await readJsonBody(req);
      const fromDate = body.from_date !== undefined ? body.from_date : activeToday;
      if (!isValidIsoDate(fromDate)) {
        throw new HttpError(400, 'from_date must be a valid YYYY-MM-DD date.');
      }
      const excludeExamDay =
        body.exclude_exam_day !== undefined ? Boolean(body.exclude_exam_day) : true;

      const preview = runInTransaction(db, () => {
        const computed = buildPlanPreview(db, fromDate, excludeExamDay);
        // Replace only future allocations (date >= fromDate); past allocations stay untouched.
        db.prepare('DELETE FROM allocations WHERE date >= ?').run(fromDate);
        const insertAlloc = db.prepare(
          'INSERT INTO allocations (topic_id, date, minutes) VALUES (?, ?, ?)',
        );
        for (const a of computed.proposed_allocations) {
          insertAlloc.run(a.topic_id, a.date, a.minutes);
        }
        return computed;
      });

      sendJson(res, 200, {
        committed: true,
        from_date: fromDate,
        summary: preview.summary,
        backlog: preview.backlog,
        warnings: preview.warnings,
        plan: buildPlanResponse(db, activeToday),
      });
      return true;
    }

    // Sessions: GET /sessions
    if (method === 'GET' && path === '/sessions') {
      const rows = db
        .prepare(
          `SELECT se.id, se.topic_id, t.title AS topic_title, s.name AS subject_name,
                  se.started_at, se.ended_at, se.minutes
           FROM sessions se
           JOIN topics t ON t.id = se.topic_id
           JOIN subjects s ON s.id = t.subject_id
           ORDER BY se.id DESC`,
        )
        .all() as unknown as StudySession[];
      sendJson(res, 200, rows);
      return true;
    }

    // Sessions: POST /sessions
    if (method === 'POST' && path === '/sessions') {
      const body = await readJsonBody(req);
      if (!isPositiveInteger(body.topic_id)) {
        throw new HttpError(400, 'topic_id must be a positive integer.');
      }
      if (!isPositiveInteger(body.minutes)) {
        throw new HttpError(400, 'minutes must be a positive integer.');
      }
      if (!isValidIsoTimestamp(body.started_at)) {
        throw new HttpError(400, 'started_at must be a valid ISO timestamp.');
      }
      if (!isValidIsoTimestamp(body.ended_at)) {
        throw new HttpError(400, 'ended_at must be a valid ISO timestamp.');
      }
      if (Date.parse(body.ended_at) < Date.parse(body.started_at)) {
        throw new HttpError(400, 'ended_at cannot be earlier than started_at.');
      }

      const markComplete = Boolean(body.mark_complete);
      const result = runInTransaction(db, () => {
        const topic = db
          .prepare(
            `SELECT id, subject_id, title, estimated_minutes, remaining_minutes, difficulty, status
             FROM topics WHERE id = ?`,
          )
          .get(body.topic_id) as unknown as Topic | undefined;
        if (!topic) {
          throw new HttpError(404, `Topic ${body.topic_id} not found.`);
        }

        const insertInfo = db
          .prepare(
            `INSERT INTO sessions (topic_id, started_at, ended_at, minutes)
             VALUES (?, ?, ?, ?)`,
          )
          .run(body.topic_id, body.started_at, body.ended_at, body.minutes);

        const nextRemaining = markComplete
          ? 0
          : Math.max(0, topic.remaining_minutes - (body.minutes as number));
        const nextStatus: TopicStatus =
          markComplete || nextRemaining === 0 ? 'completed' : 'in_progress';

        db.prepare(
          'UPDATE topics SET remaining_minutes = ?, status = ? WHERE id = ?',
        ).run(nextRemaining, nextStatus, topic.id);

        if (nextStatus === 'completed') {
          db.prepare('DELETE FROM allocations WHERE topic_id = ? AND date >= ?').run(
            topic.id,
            activeToday,
          );
        }

        return {
          session: {
            id: Number(insertInfo.lastInsertRowid),
            topic_id: topic.id,
            started_at: body.started_at,
            ended_at: body.ended_at,
            minutes: body.minutes,
          },
          topic: {
            ...topic,
            remaining_minutes: nextRemaining,
            status: nextStatus,
          },
        };
      });

      sendJson(res, 201, result);
      return true;
    }

    // Progress: GET /progress
    if (method === 'GET' && path === '/progress') {
      sendJson(res, 200, buildProgressResponse(db, activeToday));
      return true;
    }

    // Sample data: POST /sample-data
    if (method === 'POST' && path === '/sample-data') {
      const counts = loadSampleDataset(db, activeToday);
      sendJson(res, 200, {
        loaded: true,
        ...counts,
      });
      return true;
    }

    // Reset: POST /reset
    if (method === 'POST' && path === '/reset') {
      resetDatabase(db);
      sendJson(res, 200, { reset: true });
      return true;
    }

    throw new HttpError(404, `Endpoint not found: ${method} ${rawPath}`);
  } catch (err) {
    if (err instanceof HttpError) {
      sendJson(res, err.status, { error: err.message });
      return true;
    }
    const message = err instanceof Error ? err.message : 'Internal server error.';
    if (message.includes('FOREIGN KEY constraint failed')) {
      sendJson(res, 400, { error: 'Referenced record does not exist.' });
      return true;
    }
    if (message.includes('CHECK constraint failed')) {
      sendJson(res, 400, { error: 'Invalid input value.' });
      return true;
    }
    console.error('[StudyQuest API Error]', err);
    sendJson(res, 500, { error: message });
    return true;
  }
}

export type { Allocation };
