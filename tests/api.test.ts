import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { handleApiRequest } from '../server/api.ts';
import { createDatabase } from '../server/db.ts';
import type { DatabaseSync } from 'node:sqlite';

let db: DatabaseSync;
let server: Server;
let baseUrl: string;

async function apiJson<T>(
  method: string,
  path: string,
  body?: Record<string, unknown>,
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

before(async () => {
  db = createDatabase(':memory:');
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    const handled = await handleApiRequest(req, res, db, url);
    if (!handled) {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve())),
  );
  db.close();
});

describe('StudyQuest REST API & SQLite persistence', () => {
  it('rejects invalid subject and topic inputs with 400 errors', async () => {
    const badDate = await apiJson<{ error: string }>('POST', '/api/subjects', {
      name: 'Math',
      exam_date: 'not-a-date',
    });
    assert.equal(badDate.status, 400);

    const badTopic = await apiJson<{ error: string }>('POST', '/api/topics', {
      subject_id: 9999,
      title: 'Ghost',
      estimated_minutes: 30,
      difficulty: 2,
    });
    assert.equal(badTopic.status, 404);

    const subj = await apiJson<{ id: number }>('POST', '/api/subjects', {
      name: 'Temp',
      exam_date: '2026-10-20',
    });
    assert.equal(subj.status, 201);

    const negMins = await apiJson<{ error: string }>('POST', '/api/topics', {
      subject_id: subj.data.id,
      title: 'Negative',
      estimated_minutes: -5,
      difficulty: 2,
    });
    assert.equal(negMins.status, 400);

    const badDiff = await apiJson<{ error: string }>('POST', '/api/topics', {
      subject_id: subj.data.id,
      title: 'Invalid Diff',
      estimated_minutes: 30,
      difficulty: 5,
    });
    assert.equal(badDiff.status, 400);

    await apiJson('DELETE', `/api/subjects/${subj.data.id}`);
  });

  it('supports full workflow: CRUD, preview, commit, session log, replan preserving history, progress', async () => {
    const mon = '2026-10-12';
    const tue = '2026-10-13';
    const wed = '2026-10-14';
    const thu = '2026-10-15';
    const fri = '2026-10-16';
    const sat = '2026-10-17';

    // Create Math & Physics per Section 12 demo
    const math = await apiJson<{ id: number }>('POST', '/api/subjects', {
      name: 'Math',
      exam_date: fri,
    });
    const physics = await apiJson<{ id: number }>('POST', '/api/subjects', {
      name: 'Physics',
      exam_date: sat,
    });

    const mathTopic = await apiJson<{ id: number }>('POST', '/api/topics', {
      subject_id: math.data.id,
      title: 'Math Revision',
      estimated_minutes: 90,
      difficulty: 2,
    });
    await apiJson<{ id: number }>('POST', '/api/topics', {
      subject_id: physics.data.id,
      title: 'Physics Revision',
      estimated_minutes: 60,
      difficulty: 2,
    });

    // Set capacity 60m/day
    const avail = await apiJson<{ default_daily_minutes: number }>('PUT', '/api/availability', {
      default_daily_minutes: 60,
    });
    assert.equal(avail.status, 200);
    assert.equal(avail.data.default_daily_minutes, 60);

    // Preview does not persist
    const preview = await apiJson<{ proposed_allocations: Array<{ date: string; minutes: number }> }>(
      'POST',
      `/api/plan/preview?today=${mon}`,
      { from_date: mon },
    );
    assert.equal(preview.status, 200);
    assert.equal(preview.data.proposed_allocations.length, 4);

    const beforeCommit = await apiJson<{ allocations: unknown[] }>('GET', `/api/plan?today=${mon}`);
    assert.equal(beforeCommit.data.allocations.length, 0);

    // Commit persists atomically
    const commit = await apiJson<{ committed: boolean }>('POST', `/api/plan/commit?today=${mon}`, {
      from_date: mon,
    });
    assert.equal(commit.status, 200);
    assert.equal(commit.data.committed, true);

    // Log 30 min completed session on Math
    const session = await apiJson<{
      session: { id: number; minutes: number };
      topic: { remaining_minutes: number; status: string };
    }>('POST', `/api/sessions?today=${mon}`, {
      topic_id: mathTopic.data.id,
      started_at: `${mon}T10:00:00.000Z`,
      ended_at: `${mon}T10:30:00.000Z`,
      minutes: 30,
    });
    assert.equal(session.status, 201);
    assert.equal(session.data.topic.remaining_minutes, 60);
    assert.equal(session.data.topic.status, 'in_progress');

    // Replan from Tuesday keeps Monday allocation untouched
    const replan = await apiJson<{
      plan: { allocations: Array<{ date: string; subject_name: string; minutes: number }> };
    }>('POST', `/api/plan/commit?today=${tue}`, { from_date: tue });
    assert.equal(replan.status, 200);

    const monAllocs = replan.data.plan.allocations.filter((a) => a.date === mon);
    assert.equal(monAllocs.length, 1);
    assert.equal(monAllocs[0].subject_name, 'Math');
    assert.equal(monAllocs[0].minutes, 60);

    const futureAllocs = replan.data.plan.allocations.filter((a) => a.date >= tue);
    assert.deepEqual(
      futureAllocs.map((a) => ({ date: a.date, subject: a.subject_name, minutes: a.minutes })),
      [
        { date: tue, subject: 'Math', minutes: 60 },
        { date: wed, subject: 'Physics', minutes: 60 },
      ],
    );
    assert.ok(futureAllocs.every((a) => a.date < thu || a.subject_name !== 'Math'));

    // Check progress endpoint
    const prog = await apiJson<{
      total_logged_minutes: number;
      total_remaining_minutes: number;
      completion_percent: number;
    }>('GET', `/api/progress?today=${tue}`);
    assert.equal(prog.status, 200);
    assert.equal(prog.data.total_logged_minutes, 30);
    assert.equal(prog.data.total_remaining_minutes, 120);
    assert.equal(prog.data.completion_percent, 20);
  });

  it('supports sample-data load and full reset', async () => {
    const load = await apiJson<{ loaded: boolean; subjects_created: number }>(
      'POST',
      '/api/sample-data',
    );
    assert.equal(load.status, 200);
    assert.equal(load.data.subjects_created, 3);

    const reset = await apiJson<{ reset: boolean }>('POST', '/api/reset');
    assert.equal(reset.status, 200);
    assert.equal(reset.data.reset, true);

    const subs = await apiJson<unknown[]>('GET', '/api/subjects');
    assert.equal(subs.data.length, 0);
  });
});
