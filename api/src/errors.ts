import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';

export class AppError extends HttpException {
  constructor(status: number, code: string, message: string, retryable = false) {
    super({ error: { code, message, retryable } }, status);
    this.message = message;
  }
}
@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    if (error instanceof AppError) return response.status(error.getStatus()).json(error.getResponse());
    const status = error instanceof HttpException ? error.getStatus() : 500;
    // Never log provider payloads, user reasoning, or credentials.
    return response.status(status).json({ error: {
      code: status === 400 || status === 413 ? 'INVALID_INPUT' : status === 404 ? 'NOT_FOUND' : 'INTERNAL_ERROR',
      message: status === 400 || status === 413 ? 'Send a valid JSON request within the size limit.' : status === 404 ? 'This route does not exist.' : 'Something went wrong. Please try again.',
      retryable: status >= 500,
    } });
  }
}
