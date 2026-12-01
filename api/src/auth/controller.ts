import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import { z } from 'zod';
import { chatgptAccountSchema, chatgptModelSchema, chatgptStartSchema, selectProviderSchema, startSchema } from '../../../shared/src/contract';
import { AppError } from '../errors';
import { AUTH_COOKIE, ChatGPTAuth } from './chatgpt';

type Request = { headers: Record<string, string | string[] | undefined> };
type Response = {
  cookie(name: string, value: string, options: object): void;
  clearCookie(name: string, options: object): void;
  redirect(status: number, url: string): void;
};
const cookieOptions = { httpOnly: true, sameSite: 'lax', path: '/api/v1/auth/chatgpt', maxAge: 600_000 };
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AppError(400, 'INVALID_INPUT', 'Check the account, model, and provider fields.');
  return parsed.data;
}
function browserCookie(request: Request) {
  const header = request.headers.cookie;
  if (typeof header !== 'string') return '';
  const value = header.split(';').map(s => s.trim()).find(s => s.startsWith(`${AUTH_COOKIE}=`))?.slice(AUTH_COOKIE.length + 1);
  return value && /^[A-Za-z0-9_-]{20,100}$/.test(value) ? value : '';
}
export function authControllers(auth: ChatGPTAuth) {
  function localHost(request: Request) {
    if (request.headers.host !== new URL(auth.origin()).host) throw new AppError(403, 'ORIGIN_REJECTED', 'Use the configured loopback address for this connection.');
  }
  // These local mutations require a same-origin JSON fetch; OAuth callbacks use
  // their own browser-bound state/PKCE protections instead.
  function localMutation(request: Request) {
    localHost(request);
    const origin = request.headers.origin;
    const contentType = request.headers['content-type'];
    if (origin !== auth.origin() || typeof contentType !== 'string' || !/^application\/json(?:;|$)/i.test(contentType)) {
      throw new AppError(403, 'ORIGIN_REJECTED', 'Use this app’s configured loopback address to change its connection.');
    }
  }
  @Controller('api/v1')
  class ConnectionController {
    @Post('provider') @HttpCode(200) selectProvider(@Req() req: Request, @Body() body: unknown) {
      localMutation(req); auth.selectProvider(parse(selectProviderSchema, body).provider);
      return { provider: auth.providerKind() };
    }
    @Get('auth/chatgpt/session') session(@Req() req: Request) { localHost(req); return auth.publicSession(); }
    @Post('auth/chatgpt/start') @HttpCode(200) async start(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
      localMutation(req); const input = parse(chatgptStartSchema, body);
      const { authorizePath, cookie } = await auth.begin(input.accountId, input.usePlan, browserCookie(req));
      res.cookie(AUTH_COOKIE, cookie, cookieOptions); return { authorizePath };
    }
    @Get('auth/chatgpt/authorize/:state') authorize(@Param('state') state: string, @Req() req: Request, @Res() res: Response) {
      localHost(req);
      const url = auth.authorizationUrl(state, browserCookie(req)); res.redirect(302, url);
    }
    @Get('auth/chatgpt/callback') async callback(@Query() query: Record<string, unknown>, @Req() req: Request, @Res() res: Response) {
      localHost(req);
      let outcome: string;
      try { outcome = await auth.callback(query, browserCookie(req)); }
      catch (error) { auth.callbackFailure(error); outcome = 'error'; }
      if (outcome !== 'error') res.clearCookie(AUTH_COOKIE, { path: cookieOptions.path });
      res.redirect(303, `${auth.origin()}/?chatgpt_auth=${outcome}`);
    }
    @Post('auth/chatgpt/account') @HttpCode(200) account(@Req() req: Request, @Body() body: unknown) {
      localMutation(req); auth.selectAccount(parse(chatgptAccountSchema, body).accountId); return auth.publicSession();
    }
    @Post('auth/chatgpt/model') @HttpCode(200) async model(@Req() req: Request, @Body() body: unknown) {
      localMutation(req); await auth.selectModel(parse(chatgptModelSchema, body).model); return auth.publicSession();
    }
    @Post('auth/chatgpt/recheck') @HttpCode(200) async recheck(@Req() req: Request, @Body() body: unknown) {
      localMutation(req); parse(startSchema, body); auth.recheck(); await auth.connectionStatus(); return auth.publicSession();
    }
    @Post('auth/chatgpt/welcome') @HttpCode(200) welcome(@Req() req: Request, @Body() body: unknown) {
      localMutation(req); parse(startSchema, body); auth.acknowledgeWelcome(); return auth.publicSession();
    }
    @Post('auth/chatgpt/disconnect') @HttpCode(200) async disconnect(@Req() req: Request, @Body() body: unknown) {
      localMutation(req); await auth.disconnect(parse(chatgptAccountSchema, body).accountId); return auth.publicSession();
    }
  }
  return [ConnectionController];
}
