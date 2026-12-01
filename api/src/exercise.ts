import { z } from 'zod';
import { CreateAttempt, passageSchema, questionSchema, evidenceSchema, optionIdSchema } from '../../shared/src/contract';

// Private schemas and fixtures live exclusively in the API source and image.
export const privateQuestionSchema = questionSchema.extend({
  correctOptionId: optionIdSchema, explanation: z.string().trim().min(1),
  distractorNotes: z.string().trim().min(1), evidence: z.array(evidenceSchema),
}).strict();
export const exerciseSchema = z.object({
  title: z.string().trim().min(1), passages: z.array(passageSchema).max(8),
  questions: z.array(privateQuestionSchema).min(4).max(6),
}).strict();
export type Exercise = z.infer<typeof exerciseSchema>;

export function validateExercise(input: unknown, config: CreateAttempt): Exercise {
  const exercise = exerciseSchema.parse(input);
  const questions = exercise.questions;
  const expected5 = config.mode === 'mixed' ? 3 : config.mode === 'part5' ? 4 : 0;
  const expected7 = config.mode === 'mixed' ? 3 : config.mode === 'part7' ? 4 : 0;
  const fail = (message: string): never => { throw new Error(message); };
  if (questions.filter(q => q.part === 'part5').length !== expected5 ||
      questions.filter(q => q.part === 'part7').length !== expected7) fail('Invalid question counts');
  if (new Set(questions.map(q => q.id)).size !== questions.length) fail('Duplicate question IDs');
  const passages = new Map(exercise.passages.map(p => [p.id, p]));
  if (passages.size !== exercise.passages.length) fail('Duplicate passage IDs');
  for (const q of questions) {
    if (new Set(q.options.map(o => o.id)).size !== 4) fail('Duplicate option IDs');
    if (new Set(q.options.map(o => o.text.trim().toLowerCase())).size !== 4) fail('Duplicate option text');
    if (!q.options.some(o => o.id === q.correctOptionId)) fail('Invalid key');
    if (new Set(q.passageIds).size !== q.passageIds.length || q.passageIds.some(id => !passages.has(id))) fail('Invalid passage reference');
    if (q.part === 'part5' && (q.passageIds.length || q.evidence.length)) fail('Part 5 cannot reference passages');
    if (q.part === 'part7' && (!q.passageIds.length || !q.evidence.length)) fail('Part 7 needs evidence');
    for (const e of q.evidence) {
      if (!q.passageIds.includes(e.passageId) || !passages.get(e.passageId)?.text.includes(e.quote)) fail('Evidence must be an exact passage quote');
    }
  }
  if (exercise.passages.some(p => !questions.some(q => q.passageIds.includes(p.id)))) fail('Unused passage');
  return exercise;
}
