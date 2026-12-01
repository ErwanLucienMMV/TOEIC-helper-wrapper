import { z } from 'zod';

export const optionIdSchema = z.enum(['A', 'B', 'C', 'D']);
export const createAttemptSchema = z.object({
  mode: z.enum(['part5', 'part7', 'mixed']),
  difficulty: z.enum(['standard', 'challenging']),
}).strict();
export const startSchema = z.object({}).strict();
const id = z.string().min(1).max(100);
const text = z.string().trim().min(1);
const timestamp = z.iso.datetime();
export const selectableProviderSchema = z.enum(['fixture', 'openai', 'chatgpt']);
export const providerKindSchema = z.enum(['fixture', 'openai', 'chatgpt', 'unknown']);
export const providerStatusSchema = z.object({
  provider: providerKindSchema,
  state: z.enum(['fixture', 'connected', 'configuration_error', 'authentication_error', 'model_error', 'rate_limited', 'unavailable', 'signed_out', 'plan_disabled', 'sign_in_required', 'usage_limited', 'ineligible']),
  model: text.nullable(), checkedAt: timestamp, message: text,
}).strict();
export type ProviderKind = z.infer<typeof providerKindSchema>;
export type ProviderStatus = z.infer<typeof providerStatusSchema>;
export const selectProviderSchema = z.object({ provider: selectableProviderSchema }).strict();
export const selectedProviderSchema = z.object({ provider: selectableProviderSchema }).strict();
export const chatgptStartSchema = z.object({ accountId: id.nullable(), usePlan: z.boolean() }).strict();
export const chatgptAccountSchema = z.object({ accountId: id }).strict();
export const chatgptModelSchema = z.object({ model: id }).strict();
export const chatgptStartResponseSchema = z.object({ authorizePath: z.string().startsWith('/api/v1/auth/chatgpt/authorize/') }).strict();
export const chatgptSessionSchema = z.object({
  state: providerStatusSchema.shape.state,
  accountId: id.nullable(),
  accounts: z.array(z.object({ id, label: text, email: z.string().nullable(), signedIn: z.boolean(), planEnabled: z.boolean() }).strict()),
  models: z.array(z.object({ id, name: text }).strict()),
  model: id.nullable(),
  message: text,
  notice: z.string().nullable(),
  needsWelcome: z.boolean(),
  usageUrl: z.literal('https://chatgpt.com/settings/usage'),
}).strict();
export type ChatGPTSession = z.infer<typeof chatgptSessionSchema>;
export const passageSchema = z.object({ id, title: text, text }).strict();
export const questionSchema = z.object({
  id, part: z.enum(['part5', 'part7']), prompt: text,
  passageIds: z.array(id),
  options: z.array(z.object({ id: optionIdSchema, text }).strict()).length(4),
}).strict();
export const answerSchema = z.object({
  questionId: id, selectedOptionId: optionIdSchema.nullable(),
  guessed: z.boolean(), reasoning: z.string().max(2000).optional(),
}).strict();
export const submitSchema = z.object({ answers: z.array(answerSchema).max(6) }).strict();
export const evidenceSchema = z.object({ passageId: id, quote: text }).strict();
export const resultItemSchema = z.object({
  questionId: id, selectedOptionId: optionIdSchema.nullable(), correctOptionId: optionIdSchema,
  isCorrect: z.boolean(), guessed: z.boolean(), reasoning: z.string().max(2000).nullable(),
  explanation: text, distractorNotes: text, evidence: z.array(evidenceSchema),
}).strict();
export const resultSchema = z.object({
  attemptId: id, startedAt: timestamp, submittedAt: timestamp,
  elapsedMs: z.number().int().nonnegative(), correctCount: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(), items: z.array(resultItemSchema),
}).strict();
const summary = { attemptId: id, title: text, questionCount: z.number().int().positive(), provider: providerKindSchema, ...createAttemptSchema.shape };
export const readySchema = z.object({ ...summary, status: z.literal('ready') }).strict();
export const inProgressSchema = z.object({
  ...summary, status: z.literal('in_progress'), startedAt: timestamp,
  passages: z.array(passageSchema), questions: z.array(questionSchema),
}).strict();
export const submittedSchema = z.object({
  ...summary, status: z.literal('submitted'), startedAt: timestamp,
  passages: z.array(passageSchema), questions: z.array(questionSchema), result: resultSchema,
}).strict();
export const attemptSchema = z.discriminatedUnion('status', [readySchema, inProgressSchema, submittedSchema]);
export const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string(), retryable: z.boolean() }).strict() }).strict();
export const draftSchema = z.array(answerSchema).max(6);
export type CreateAttempt = z.infer<typeof createAttemptSchema>;
export type Answer = z.infer<typeof answerSchema>;
export type Attempt = z.infer<typeof attemptSchema>;
export type ActiveAttempt = z.infer<typeof inProgressSchema> | z.infer<typeof submittedSchema>;
export type Question = z.infer<typeof questionSchema>;
export type Result = z.infer<typeof resultSchema>;
export type OptionId = z.infer<typeof optionIdSchema>;
