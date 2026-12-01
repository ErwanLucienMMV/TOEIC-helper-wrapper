import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import { CreateAttempt, ProviderKind, ProviderStatus, providerStatusSchema } from '../../shared/src/contract';
import { Exercise, exerciseSchema, validateExercise } from './exercise';
import { fixture } from './fixture';
import { AppError } from './errors';
import { ChatGPTProvider } from './auth/provider';
import { exerciseInstructions, lessonPrompt } from './prompts';

export interface QuestionProvider {
  generate(config: CreateAttempt): Promise<Exercise>;
  kind(): ProviderKind;
  connectionStatus(): Promise<ProviderStatus>;
}
export class Provider implements QuestionProvider {
  constructor(private readonly makeClient: (options: ConstructorParameters<typeof OpenAI>[0]) => Pick<OpenAI, 'responses' | 'models'> = options => new OpenAI(options), private readonly chatgpt?: ChatGPTProvider) {}
  kind(): ProviderKind {
    if (this.chatgpt) return this.chatgpt.auth.providerKind();
    const name = process.env.QUESTION_PROVIDER ?? 'fixture';
    return name === 'fixture' || name === 'openai' || name === 'chatgpt' ? name : 'unknown';
  }
  private checking: { kind: ProviderKind; promise: Promise<ProviderStatus> } | null = null;
  connectionStatus(): Promise<ProviderStatus> {
    // Share concurrent checks; do not cache a successful credential check indefinitely.
    const kind = this.kind();
    if (this.checking?.kind === kind) return this.checking.promise;
    const promise = this.checkConnection(kind).finally(() => { if (this.checking?.promise === promise) this.checking = null; });
    this.checking = { kind, promise }; return promise;
  }
  private async checkConnection(provider: ProviderKind): Promise<ProviderStatus> {
    if (provider === 'chatgpt' && this.chatgpt) return this.chatgpt.auth.connectionStatus();
    const model = provider === 'openai' ? process.env.OPENAI_MODEL?.trim() || null : null;
    const status = (state: ProviderStatus['state'], message: string) => providerStatusSchema.parse({
      provider, state, model, checkedAt: new Date().toISOString(), message,
    });
    if (provider === 'fixture') return status('fixture', 'Sample questions are enabled. OpenAI is not being used for new lessons.');
    if (provider === 'unknown') return status('configuration_error', 'Choose OpenAI or fixture mode in the API configuration.');
    if (provider === 'chatgpt') return status('configuration_error', 'The ChatGPT connection service is not configured.');
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey || !model) return status('configuration_error', 'An API key and model are required. Update the API configuration, restart the API, then check again.');
    try {
      const client = this.makeClient({ apiKey, timeout: 10_000, maxRetries: 0 });
      await client.models.retrieve(model);
      return status('connected', 'API key accepted and configured model accessible. Billing and lesson generation are checked when you prepare a lesson.');
    } catch (error) {
      if (error instanceof OpenAI.AuthenticationError) return status('authentication_error', 'The API key was rejected. It may be invalid, revoked, or expired. Update the API configuration and check again.');
      if (error instanceof OpenAI.PermissionDeniedError) return status('model_error', 'OpenAI denied this check. Check the API key’s model-read permission and access to the configured model.');
      if (error instanceof OpenAI.NotFoundError) return status('model_error', 'The configured model is unavailable to this API key. Check its name and your model access.');
      if (error instanceof OpenAI.RateLimitError) return status('rate_limited', 'OpenAI is rate-limiting the check. Wait and try again; check your quota if this continues.');
      return status('unavailable', 'OpenAI could not be reached or checked. Check your connection and try again.');
    }
  }
  async generate(config: CreateAttempt): Promise<Exercise> {
    const provider = this.kind();
    if (provider === 'chatgpt') {
      if (!this.chatgpt) throw new AppError(503, 'PROVIDER_CONFIG', 'The ChatGPT connection service is not configured.');
      return this.chatgpt.generate(config);
    }
    if (provider === 'fixture') return fixture(config);
    if (provider !== 'openai') throw new AppError(503, 'PROVIDER_CONFIG', 'Choose fixture or openai as the question provider.');
    if (!process.env.OPENAI_API_KEY || !process.env.OPENAI_MODEL) throw new AppError(503, 'PROVIDER_CONFIG', 'Set OPENAI_API_KEY and OPENAI_MODEL in the API configuration, or choose fixture mode.');
    const client = this.makeClient({ apiKey: process.env.OPENAI_API_KEY, timeout: 120_000, maxRetries: 0 });
    try {
      const response = await client.responses.parse({
        model: process.env.OPENAI_MODEL, store: false, max_output_tokens: 12000,
        input: [
          { role: 'system', content: exerciseInstructions },
          { role: 'user', content: lessonPrompt(config) },
        ],
        text: { format: zodTextFormat(exerciseSchema, 'toeic_exercise') },
      });
      if (response.status === 'incomplete') throw new AppError(502, 'PROVIDER_INCOMPLETE', 'The exercise was cut short. Try generating another lesson.', true);
      if (response.output.some(item => item.type === 'message' && item.content.some(c => c.type === 'refusal'))) throw new AppError(502, 'PROVIDER_REFUSAL', 'The provider could not generate this exercise. Please try again.', true);
      if (!response.output_parsed) throw new AppError(502, 'PROVIDER_INVALID_OUTPUT', 'The exercise could not be validated. Please try again.', true);
      return validateExercise(response.output_parsed, config);
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof OpenAI.APIConnectionTimeoutError) throw new AppError(504, 'PROVIDER_TIMEOUT', 'Generation took too long. Please try again.', true);
      if (error instanceof OpenAI.RateLimitError) throw new AppError(429, 'PROVIDER_RATE_LIMIT', 'The provider is busy or its quota was reached. Wait a little and try again.', true);
      if (error instanceof OpenAI.AuthenticationError || error instanceof OpenAI.PermissionDeniedError) throw new AppError(503, 'PROVIDER_CONFIG', 'Check the API key and model access in the API configuration.');
      if (error instanceof OpenAI.APIConnectionError) throw new AppError(502, 'PROVIDER_UNAVAILABLE', 'The provider could not be reached. Please try again.', true);
      if (error instanceof OpenAI.APIError) throw new AppError(502, 'PROVIDER_UNAVAILABLE', 'The provider could not complete generation. Check the configured model and try again.', true);
      throw new AppError(502, 'PROVIDER_INVALID_OUTPUT', 'The exercise failed validation. Please generate another lesson.', true);
    }
  }
}
