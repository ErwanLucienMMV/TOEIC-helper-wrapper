import { Component, OnDestroy, OnInit, signal, computed } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { z } from 'zod';
import { ActiveAttempt, Answer, Attempt, CreateAttempt, OptionId, Question, Result, attemptSchema, createAttemptSchema, draftSchema, errorSchema, resultSchema, startSchema, submitSchema } from '../../shared/src/contract';

const ACTIVE_KEY = 'reading-room.active.v1';
const draftKey = (id: string) => `reading-room.draft.v1.${id}`;

@Component({ selector: 'app-root', standalone: true, imports: [FormsModule], templateUrl: './app.html' })
export class AppComponent implements OnInit, OnDestroy {
  mode: CreateAttempt['mode'] = 'mixed';
  difficulty: CreateAttempt['difficulty'] = 'standard';
  readonly attempt = signal<Attempt | null>(null);
  readonly answers = signal<Record<string, Answer>>({});
  readonly busy = signal(false);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly storageWarning = signal('');
  readonly confirming = signal(false);
  readonly now = signal(Date.now());
  private clockOffset = 0;
  private interval = setInterval(() => this.now.set(Date.now() + this.clockOffset), 500);
  private retryAction: (() => Promise<void>) | null = null;
  readonly active = computed<ActiveAttempt | null>(() => {
    const attempt = this.attempt();
    return attempt && attempt.status !== 'ready' ? attempt : null;
  });
  readonly result = computed(() => {
    const a = this.attempt(); return a?.status === 'submitted' ? a.result : null;
  });
  readonly unanswered = computed(() => this.active()?.questions.filter(q => !this.answers()[q.id]?.selectedOptionId).length ?? 0);
  readonly answered = computed(() => (this.active()?.questionCount ?? 0) - this.unanswered());
  readonly elapsed = computed(() => {
    const a = this.active();
    return this.result()?.elapsedMs ?? (a ? Math.max(0, this.now() - Date.parse(a.startedAt)) : 0);
  });
  readonly progress = computed(() => this.active() ? 100 * this.answered() / this.active()!.questionCount : 0);

  async ngOnInit() {
    const id = this.read(ACTIVE_KEY);
    if (id) await this.perform(() => this.restore(id));
    this.loading.set(false);
  }
  ngOnDestroy() { clearInterval(this.interval); }
  private read(key: string) {
    try { return localStorage.getItem(key); }
    catch { this.storageWarning.set('Browser storage is unavailable. Keep this tab open to preserve your draft.'); return null; }
  }
  private save(key: string, value: string | null) {
    try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); }
    catch { this.storageWarning.set('Your draft could not be saved in this browser. Keep this tab open until you submit.'); }
  }
  private async request<T>(path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 145_000);
    try {
      const response = await fetch(`/api/v1${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal,
      });
      const date = response.headers.get('Date');
      if (date && Number.isFinite(Date.parse(date))) { this.clockOffset = Date.parse(date) - Date.now(); this.now.set(Date.now() + this.clockOffset); }
      const data: unknown = await response.json();
      if (!response.ok) {
        const parsed = errorSchema.safeParse(data);
        throw new Error(parsed.success ? parsed.data.error.message : 'The server could not complete this request. Please try again.');
      }
      return schema.parse(data);
    } catch (error) {
      if (error instanceof TypeError || (error instanceof DOMException && error.name === 'AbortError')) throw new Error('The server could not be reached in time. Check your connection, then retry. Your saved lesson is safe.');
      if (error instanceof z.ZodError) throw new Error('The server returned an unexpected response. Please retry.');
      throw error;
    } finally { clearTimeout(timeout); }
  }
  private async perform(action: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true); this.error.set(''); this.retryAction = action;
    try { await action(); this.retryAction = null; }
    catch (error) { this.error.set(error instanceof Error ? error.message : 'Something went wrong. Please retry.'); }
    finally { this.busy.set(false); }
  }
  retry() { return this.retryAction ? this.perform(this.retryAction) : Promise.resolve(); }
  private async restore(id: string) {
    const attempt = await this.request(`/attempts/${encodeURIComponent(id)}`, attemptSchema);
    this.setAttempt(attempt);
  }
  private setAttempt(attempt: Attempt) {
    this.attempt.set(attempt); this.save(ACTIVE_KEY, attempt.attemptId);
    if (attempt.status === 'submitted') {
      this.answers.set(Object.fromEntries(attempt.result.items.map(i => [i.questionId, { questionId: i.questionId, selectedOptionId: i.selectedOptionId, guessed: i.guessed, reasoning: i.reasoning ?? '' }])));
      this.save(draftKey(attempt.attemptId), null);
    } else {
      const raw = this.read(draftKey(attempt.attemptId));
      try {
        const draft = draftSchema.parse(raw ? JSON.parse(raw) : []);
        this.answers.set(Object.fromEntries(draft.filter(a => attempt.status !== 'in_progress' || attempt.questions.some(q => q.id === a.questionId)).map(a => [a.questionId, a])));
      } catch { this.storageWarning.set('A saved draft could not be restored. Your server lesson and timer are still available.'); this.answers.set({}); }
    }
  }
  async generate() {
    await this.perform(async () => {
      const config = createAttemptSchema.parse({ mode: this.mode, difficulty: this.difficulty });
      this.setAttempt(await this.request('/attempts', attemptSchema, config));
      this.focusHeading();
    });
  }
  async start() {
    const id = this.attempt()?.attemptId; if (!id) return;
    await this.perform(async () => {
      this.setAttempt(await this.request(`/attempts/${encodeURIComponent(id)}/start`, attemptSchema, startSchema.parse({})));
      this.focusHeading();
    });
  }
  change(questionId: string, update: Partial<Answer>) {
    const answer: Answer = { ...(this.answers()[questionId] ?? { questionId, selectedOptionId: null, guessed: false }), ...update };
    this.answers.update(answers => ({ ...answers, [questionId]: answer }));
    const attempt = this.attempt();
    if (attempt) this.save(draftKey(attempt.attemptId), JSON.stringify(Object.values(this.answers())));
  }
  choose(id: string, value: OptionId) { this.change(id, { selectedOptionId: value }); }
  closeConfirmation() {
    this.confirming.set(false);
    setTimeout(() => document.getElementById('submit-answers')?.focus());
  }
  async submit() {
    if (this.unanswered() && !this.confirming()) { this.confirming.set(true); setTimeout(() => document.getElementById('confirm-submit')?.focus()); return; }
    this.confirming.set(false);
    const attempt = this.active(); if (!attempt) return;
    const payload = submitSchema.parse({ answers: Object.values(this.answers()) });
    await this.perform(async () => {
      const result = await this.request(`/attempts/${encodeURIComponent(attempt.attemptId)}/submit`, resultSchema, payload);
      this.setAttempt({ ...attempt, status: 'submitted', result });
      this.focusHeading();
    });
  }
  newLesson() {
    if (this.busy()) return;
    this.save(ACTIVE_KEY, null); this.attempt.set(null); this.answers.set({}); this.error.set(''); this.confirming.set(false); this.retryAction = null;
    this.focusHeading();
  }
  private focusHeading() { setTimeout(() => document.getElementById('view-heading')?.focus()); }
  duration(ms: number) {
    const total = Math.floor(ms / 1000);
    return `${Math.floor(total / 60).toString().padStart(2, '0')}:${(total % 60).toString().padStart(2, '0')}`;
  }
  lessonLabel(mode: string) { return mode === 'mixed' ? 'Mixed practice' : mode === 'part5' ? 'Part 5 · Incomplete sentences' : 'Part 7 · Reading comprehension'; }
  optionText(question: Question, id: OptionId | null) { return id ? `${id}. ${question.options.find(o => o.id === id)?.text ?? ''}` : 'Unanswered'; }
  item(id: string) { return this.result()?.items.find(i => i.questionId === id); }
  passageTitle(id: string) { return this.active()?.passages.find(p => p.id === id)?.title ?? 'Source'; }
}
