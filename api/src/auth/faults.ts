import { AppError } from '../errors';
import { ProviderStatus } from '../../../shared/src/contract';

export class ChatGPTFault extends AppError {
  constructor(readonly state: ProviderStatus['state'], status: number, code: string, message: string, retryable = false) {
    super(status, code, message, retryable);
  }
}
export function subscriptionFault(status: number, code?: string, refreshing = false): ChatGPTFault {
  if (refreshing && ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'].includes(code ?? '')) {
    return new ChatGPTFault('sign_in_required', 401, 'CHATGPT_SIGN_IN_REQUIRED', 'Your ChatGPT session needs a new sign-in. Continue with the saved account.');
  }
  if (code === 'subscription_sharing_usage_limit_exceeded') return new ChatGPTFault('usage_limited', 429, 'CHATGPT_USAGE_LIMIT', 'ChatGPT plan or app usage limit reached. Manage usage in ChatGPT settings. Signing in again will not replenish the allowance.');
  if (code === 'subscription_sharing_user_not_eligible') return new ChatGPTFault('ineligible', 403, 'CHATGPT_INELIGIBLE', 'This account or workspace is not eligible for ChatGPT plan usage in this app.');
  if (['subscription_sharing_unsupported_capability', 'subscription_sharing_route_not_supported'].includes(code ?? '')) return new ChatGPTFault('model_error', 502, 'CHATGPT_UNSUPPORTED', 'The selected model or subscription route does not support this request. Choose another available model.');
  if (['subscription_sharing_invalid_user'].includes(code ?? '') || status === 401) return new ChatGPTFault('sign_in_required', 401, 'CHATGPT_SIGN_IN_REQUIRED', 'ChatGPT did not accept the saved session. Check the selected account or sign in again.');
  if (status === 403 || code === 'invalid_client') return new ChatGPTFault('model_error', 403, 'CHATGPT_ACCESS_DENIED', 'ChatGPT denied this request. Check account, workspace, client eligibility, and model access.');
  if (status === 429) return new ChatGPTFault('rate_limited', 429, 'CHATGPT_RATE_LIMIT', 'ChatGPT is rate-limiting requests. Wait before trying again.', true);
  return new ChatGPTFault('unavailable', 503, 'CHATGPT_UNAVAILABLE', 'ChatGPT is temporarily unavailable or could not be reached. Your saved connection has been kept.', true);
}
