import type { DatabaseSync } from 'node:sqlite';
import { addDaysIso, getLocalTodayIso } from '../shared/validation.ts';
import { generateSchedule } from '../shared/scheduler.ts';
import type { Difficulty, SchedulerTopicInput, TopicStatus } from '../shared/types.ts';
import { runInTransaction, setDefaultDailyMinutes } from './db.ts';

/**
 * Loads a realistic sample dataset anchored to `today` so upcoming exams,
 * daily allocations, progress rings, and session history feel immediately real.
 */
export function loadSampleDataset(
  db: DatabaseSync,
  today: string = getLocalTodayIso(),
): { subjects_created: number; topics_created: number; allocations_created: number } {
  return runInTransaction(db, () => {
    db.exec(`
      DELETE FROM sessions;
      DELETE FROM allocations;
      DELETE FROM topics;
      DELETE FROM subjects;
      DELETE FROM availability;
    `);

    const dailyMinutes = 240;
    setDefaultDailyMinutes(db, dailyMinutes);

    const insertSubject = db.prepare(
      'INSERT INTO subjects (name, exam_date) VALUES (?, ?)',
    );
    const insertTopic = db.prepare(
      `INSERT INTO topics (subject_id, title, estimated_minutes, remaining_minutes, difficulty, status)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const insertSession = db.prepare(
      `INSERT INTO sessions (topic_id, started_at, ended_at, minutes)
       VALUES (?, ?, ?, ?)`,
    );

    const mathId = Number(insertSubject.run('Mathematics', addDaysIso(today, 12)).lastInsertRowid);
    const physicsId = Number(insertSubject.run('Physics', addDaysIso(today, 16)).lastInsertRowid);
    const chemId = Number(insertSubject.run('Chemistry', addDaysIso(today, 20)).lastInsertRowid);

    // Mathematics (mostly done ~80-90%)
    const m1 = Number(insertTopic.run(mathId, 'Sets, Relations & Functions', 90, 0, 1, 'completed').lastInsertRowid);
    const m2 = Number(insertTopic.run(mathId, 'Matrices & Determinants', 90, 0, 2, 'completed').lastInsertRowid);
    const m3 = Number(insertTopic.run(mathId, 'Differential Calculus', 120, 0, 3, 'completed').lastInsertRowid);
    insertTopic.run(mathId, 'Linear Algebra – Eigenvalues', 60, 45, 3, 'in_progress');
    insertTopic.run(mathId, 'Probability', 60, 60, 2, 'todo');

    // Physics (~70%)
    const p1 = Number(insertTopic.run(physicsId, 'Kinematics & Laws of Motion', 90, 0, 1, 'completed').lastInsertRowid);
    const p2 = Number(insertTopic.run(physicsId, 'Work, Energy & Power', 90, 0, 2, 'completed').lastInsertRowid);
    const p3 = Number(insertTopic.run(physicsId, 'Electrostatics', 90, 0, 2, 'completed').lastInsertRowid);
    insertTopic.run(physicsId, 'Current Electricity', 90, 90, 3, 'todo');
    insertTopic.run(physicsId, 'Wave Optics & Interference', 60, 60, 2, 'todo');

    // Chemistry (~65%)
    const c1 = Number(insertTopic.run(chemId, 'Atomic Structure', 60, 0, 1, 'completed').lastInsertRowid);
    const c2 = Number(insertTopic.run(chemId, 'Chemical Bonding', 90, 0, 2, 'completed').lastInsertRowid);
    const c3 = Number(insertTopic.run(chemId, 'Thermodynamics', 90, 0, 3, 'completed').lastInsertRowid);
    insertTopic.run(chemId, 'Coordination Compounds', 60, 60, 3, 'todo');
    insertTopic.run(chemId, 'Chemical Kinetics', 60, 60, 2, 'todo');

    // Past & today's logged sessions so "Study Time Today" and history show meaningful progress
    const twoDaysAgo = addDaysIso(today, -2);
    const yesterday = addDaysIso(today, -1);
    insertSession.run(m1, `${twoDaysAgo}T14:00:00.000Z`, `${twoDaysAgo}T15:30:00.000Z`, 90);
    insertSession.run(m2, `${twoDaysAgo}T16:00:00.000Z`, `${twoDaysAgo}T17:30:00.000Z`, 90);
    insertSession.run(m3, `${yesterday}T14:00:00.000Z`, `${yesterday}T16:00:00.000Z`, 120);
    insertSession.run(p1, `${yesterday}T16:30:00.000Z`, `${yesterday}T18:00:00.000Z`, 90);
    insertSession.run(p2, `${today}T09:00:00.000Z`, `${today}T10:30:00.000Z`, 90);
    insertSession.run(p3, `${today}T11:00:00.000Z`, `${today}T12:00:00.000Z`, 60);
    insertSession.run(c1, `${yesterday}T18:30:00.000Z`, `${yesterday}T19:30:00.000Z`, 60);
    insertSession.run(c2, `${yesterday}T19:45:00.000Z`, `${yesterday}T21:15:00.000Z`, 90);
    insertSession.run(c3, `${today}T14:00:00.000Z`, `${today}T14:45:00.000Z`, 45);

    const lightDay = addDaysIso(today, 3);
    db.prepare('INSERT INTO availability (date, minutes) VALUES (?, ?)').run(lightDay, 120);

    const topicRows = db
      .prepare(
        `SELECT t.id, t.subject_id, t.title, s.name AS subject_name, s.exam_date,
                t.remaining_minutes, t.difficulty, t.status
         FROM topics t
         JOIN subjects s ON s.id = t.subject_id
         ORDER BY t.id ASC`,
      )
      .all() as unknown as SchedulerTopicInput[];

    const schedule = generateSchedule({
      fromDate: today,
      defaultDailyMinutes: dailyMinutes,
      availabilityByDate: { [lightDay]: 120 },
      topics: topicRows.map((r) => ({
        ...r,
        difficulty: r.difficulty as Difficulty,
        status: r.status as TopicStatus,
      })),
    });

    const insertAlloc = db.prepare(
      'INSERT INTO allocations (topic_id, date, minutes) VALUES (?, ?, ?)',
    );
    for (const alloc of schedule.allocations) {
      insertAlloc.run(alloc.topic_id, alloc.date, alloc.minutes);
    }

    return {
      subjects_created: 3,
      topics_created: 15,
      allocations_created: schedule.allocations.length,
    };
  });
}

export function resetDatabase(db: DatabaseSync): void {
  runInTransaction(db, () => {
    db.exec(`
      DELETE FROM sessions;
      DELETE FROM allocations;
      DELETE FROM topics;
      DELETE FROM subjects;
      DELETE FROM availability;
    `);
    setDefaultDailyMinutes(db, 120);
  });
}
