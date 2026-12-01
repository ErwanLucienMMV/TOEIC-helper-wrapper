import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Answer, Attempt, CreateAttempt, ProviderKind, Result, attemptSchema, resultSchema } from '../../shared/src/contract';
import { Exercise, validateExercise } from './exercise';
import { AppError } from './errors';

type Row = { id: string; exercise: string; mode: CreateAttempt['mode']; difficulty: CreateAttempt['difficulty']; started_at: string | null; result: string | null };
export class AttemptStore {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS exercises (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS attempts (
        id TEXT PRIMARY KEY, exercise_id TEXT NOT NULL REFERENCES exercises(id),
        mode TEXT NOT NULL, difficulty TEXT NOT NULL, started_at TEXT, result TEXT
      );`);
  }
  close() { this.db.close(); }
  private atomic<T>(action: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const value = action(); this.db.exec('COMMIT'); return value; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  private row(id: string): Row {
    const row = this.db.prepare(`SELECT a.id, e.payload AS exercise, a.mode, a.difficulty, a.started_at, a.result
      FROM attempts a JOIN exercises e ON e.id = a.exercise_id WHERE a.id = ?`).get(id) as Row | undefined;
    if (!row) throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'This lesson could not be found. You can create a new lesson.');
    return row;
  }
  create(config: CreateAttempt, input: Exercise, provider: ProviderKind = 'unknown'): Attempt {
    const exercise = validateExercise(input, config);
    const id = randomUUID();
    const exerciseId = randomUUID();
    this.atomic(() => {
      this.db.prepare('INSERT INTO exercises(id, payload) VALUES (?, ?)').run(exerciseId, JSON.stringify({ ...exercise, provider }));
      this.db.prepare('INSERT INTO attempts(id, exercise_id, mode, difficulty) VALUES (?, ?, ?, ?)').run(id, exerciseId, config.mode, config.difficulty);
    });
    return this.get(id);
  }
  get(id: string): Attempt {
    const row = this.row(id);
    const exercise = JSON.parse(row.exercise) as Exercise & { provider?: ProviderKind };
    const summary = { attemptId: row.id, title: exercise.title, questionCount: exercise.questions.length, mode: row.mode, difficulty: row.difficulty, provider: exercise.provider ?? 'unknown' };
    if (!row.started_at) return attemptSchema.parse({ ...summary, status: 'ready' });
    // Whitelist the public fields rather than stripping a private key opportunistically.
    const questions = exercise.questions.map(q => ({ id: q.id, part: q.part, prompt: q.prompt,
      passageIds: q.passageIds, options: q.options.map(o => ({ id: o.id, text: o.text })) }));
    const active = { ...summary, startedAt: row.started_at, passages: exercise.passages, questions };
    return attemptSchema.parse(row.result
      ? { ...active, status: 'submitted', result: JSON.parse(row.result) }
      : { ...active, status: 'in_progress' });
  }
  start(id: string): Attempt {
    this.atomic(() => {
      const row = this.row(id);
      if (row.result) throw new AppError(409, 'ALREADY_SUBMITTED', 'This lesson is already submitted. Open the saved result.');
      if (!row.started_at) this.db.prepare('UPDATE attempts SET started_at = ? WHERE id = ?').run(new Date().toISOString(), id);
    });
    return this.get(id);
  }
  submit(id: string, answers: Answer[]): Result {
    return this.atomic(() => {
      const row = this.row(id);
      if (!row.started_at) throw new AppError(409, 'NOT_STARTED', 'Start the lesson before submitting.');
      if (row.result) return resultSchema.parse(JSON.parse(row.result));
      const exercise = JSON.parse(row.exercise) as Exercise;
      const byId = new Map(answers.map(a => [a.questionId, a]));
      if (byId.size !== answers.length || answers.some(a => !exercise.questions.some(q => q.id === a.questionId))) {
        throw new AppError(400, 'INVALID_INPUT', 'Answers must reference unique questions from this lesson.');
      }
      const submittedAt = new Date(Math.max(Date.now(), Date.parse(row.started_at))).toISOString();
      const items = exercise.questions.map(q => {
        const answer = byId.get(q.id);
        return { questionId: q.id, selectedOptionId: answer?.selectedOptionId ?? null,
          correctOptionId: q.correctOptionId, isCorrect: answer?.selectedOptionId === q.correctOptionId,
          guessed: answer?.guessed ?? false, reasoning: answer?.reasoning ?? null,
          explanation: q.explanation, distractorNotes: q.distractorNotes, evidence: q.evidence };
      });
      const result = resultSchema.parse({ attemptId: id, startedAt: row.started_at, submittedAt,
        elapsedMs: Date.parse(submittedAt) - Date.parse(row.started_at),
        correctCount: items.filter(i => i.isCorrect).length, totalCount: items.length, items });
      this.db.prepare('UPDATE attempts SET result = ? WHERE id = ? AND result IS NULL').run(JSON.stringify(result), id);
      return result;
    });
  }
}
