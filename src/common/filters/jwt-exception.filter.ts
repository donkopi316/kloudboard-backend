import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  UnauthorizedException,
  HttpStatus,
  HttpException,
} from '@nestjs/common';
import { Response } from 'express';

@Catch()
export class JwtExceptionFilter implements ExceptionFilter {
  catch(exception: any, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest();

    const isJwtError =
      exception?.name === 'JsonWebTokenError' ||
      exception?.name === 'TokenExpiredError' ||
      exception?.name === 'NotBeforeError' ||
      exception?.message?.includes('jwt') ||
      exception?.message?.includes('token') ||
      exception instanceof UnauthorizedException ||
      (exception instanceof HttpException && exception.getStatus() === HttpStatus.UNAUTHORIZED);

    if (!isJwtError && !(exception instanceof HttpException)) {
      throw exception;
    }

    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.UNAUTHORIZED;
    const res = exception instanceof HttpException ? exception.getResponse() : null;
    const message =
      (typeof res === 'string' ? res : null) ||
      (typeof res === 'object' && res !== null && typeof (res as any).message === 'string'
        ? (res as any).message
        : null) ||
      (Array.isArray((res as any)?.message) ? (res as any).message[0] : null) ||
      exception?.message ||
      exception?.name ||
      'Unauthorized';

    const url = request.url || request.path || 'unknown';

    response.status(status).json({
      statusCode: status,
      message,
      timestamp: new Date().toISOString(),
      path: url,
    });
  }
}
