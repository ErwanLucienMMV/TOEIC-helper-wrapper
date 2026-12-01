import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import { CreateAttempt } from '../../../shared/src/contract';
import { exerciseSchema, validateExercise } from '../exercise';
import { AppError } from '../errors';
import { exerciseInstructions, lessonPrompt } from '../prompts';
import { ChatGPTAuth } from './chatgpt';
import { ChatGPTFault, subscriptionFault } from './faults';

export class ChatGPTProvider {
  constructor(readonly auth: ChatGPTAuth, private readonly makeClient: (options: ConstructorParameters<typeof OpenAI>[0]) => Pick<OpenAI, 'responses'> = options => new OpenAI(options), private readonly deadlineMs = 120_000) {}
  async generate(config: CreateAttempt) {
    const context = await this.auth.generationContext();
    const deadline = AbortSignal.timeout(this.deadlineMs);
    try {
      const client = this.makeClient({ apiKey: context.accessToken, baseURL: this.auth.apiBase, timeout: 120_000, maxRetries: 0 });
      const stream = await client.responses.create({
        model: context.model, store: false, stream: true,
        input: [{ role: 'developer', content: exerciseInstructions }, { role: 'user', content: lessonPrompt(config) }],
        text: { format: zodTextFormat(exerciseSchema, 'toeic_exercise') },
      }, { signal: deadline });
      let completed: OpenAI.Responses.Response | null = null;
      for await (const event of stream) {
        if (event.type === 'response.failed') throw subscriptionFault(502, event.response.error?.code);
        if (event.type === 'error') throw subscriptionFault(502, event.code ?? undefined);
        if (event.type === 'response.incomplete') throw new AppError(502, 'PROVIDER_INCOMPLETE', 'The lesson was cut short. Try again when the connection is available.', true);
        if (event.type === 'response.completed') completed = event.response;
      }
      if (!completed || completed.status !== 'completed') throw new AppError(502, 'PROVIDER_INCOMPLETE', 'The lesson stream ended before completion. No partial lesson was saved.', true);
      const content = completed.output.flatMap(item => item.type === 'message' ? item.content : []);
      if (content.some(item => item.type === 'refusal')) throw new AppError(502, 'PROVIDER_REFUSAL', 'ChatGPT could not generate this lesson. You can try another lesson.', true);
      const text = content.filter(item => item.type === 'output_text').map(item => item.text).join('');
      return validateExercise(JSON.parse(text), config);
    } catch (error) {
      let fault: AppError;
      if (deadline.aborted) fault = new AppError(504, 'PROVIDER_TIMEOUT', 'Lesson generation exceeded its time limit. No partial lesson was saved. You can try again.', true);
      else if (error instanceof ChatGPTFault || error instanceof AppError) fault = error;
      else if (error instanceof OpenAI.APIError) {
        const code = error.code ?? (typeof error.error === 'object' && error.error && 'code' in error.error ? String(error.error.code) : undefined);
        fault = (error.status === 400 || error.status === 422) && !code?.startsWith('subscription_sharing_')
          ? new ChatGPTFault('model_error', 502, 'CHATGPT_UNSUPPORTED', 'ChatGPT rejected the lesson format or request parameters. Check that the selected model supports Structured Outputs.')
          : subscriptionFault(error.status ?? 503, code);
      }
      else if (error instanceof OpenAI.APIConnectionError) fault = subscriptionFault(503);
      else fault = new AppError(502, 'PROVIDER_INVALID_OUTPUT', 'The completed lesson failed validation. Please try another lesson.', true);
      this.auth.recordFailure(fault, context.accountId);
      throw fault;
    }
  }
}
