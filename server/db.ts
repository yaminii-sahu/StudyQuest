import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DEFAULT_DAILY_MINUTES = 60;

export function createDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL CHECK(length(trim(name)) > 0),
      exam_date TEXT NOT NULL CHECK(length(exam_date) = 10)
    );

    CREATE TABLE IF NOT EXISTS topics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL,
      title TEXT NOT NULL CHECK(length(trim(title)) > 0),
      estimated_minutes INTEGER NOT NULL CHECK(estimated_minutes > 0),
      remaining_minutes INTEGER NOT NULL CHECK(remaining_minutes >= 0),
      difficulty INTEGER NOT NULL CHECK(difficulty IN (1, 2, 3)),
      status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo', 'in_progress', 'completed')),
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS availability (
      date TEXT PRIMARY KEY CHECK(length(date) = 10),
      minutes INTEGER NOT NULL CHECK(minutes >= 0)
    );

    CREATE TABLE IF NOT EXISTS allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      topic_id INTEGER NOT NULL,
      date TEXT NOT NULL CHECK(length(date) = 10),
      minutes INTEGER NOT NULL CHECK(minutes > 0),
      FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE,
      UNIQUE(topic_id, date)
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      topic_id INTEGER NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT NOT NULL,
      minutes INTEGER NOT NULL CHECK(minutes > 0),
      FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_topics_subject_id ON topics(subject_id);
    CREATE INDEX IF NOT EXISTS idx_allocations_date ON allocations(date);
    CREATE INDEX IF NOT EXISTS idx_allocations_topic_id ON allocations(topic_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_topic_id ON sessions(topic_id);
  `);

  const existingDefault = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get('default_daily_minutes') as { value: string } | undefined;

  if (!existingDefault) {
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(
      'default_daily_minutes',
      String(DEFAULT_DAILY_MINUTES),
    );
  }

  return db;
}

export function getDefaultDailyMinutes(db: DatabaseSync): number {
  const row = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get('default_daily_minutes') as { value: string } | undefined;
  const parsed = row ? Number(row.value) : DEFAULT_DAILY_MINUTES;
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : DEFAULT_DAILY_MINUTES;
}

export function setDefaultDailyMinutes(db: DatabaseSync, minutes: number): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES ('default_daily_minutes', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(String(minutes));
}

export function getAvailabilityMap(db: DatabaseSync): Record<string, number> {
  const rows = db
    .prepare('SELECT date, minutes FROM availability ORDER BY date ASC')
    .all() as Array<{ date: string; minutes: number }>;
  const map: Record<string, number> = {};
  for (const r of rows) {
    map[r.date] = r.minutes;
  }
  return map;
}

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}
