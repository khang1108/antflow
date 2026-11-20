import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import {
  ConflictError as RepoConflictError,
  NotFoundError as RepoNotFoundError,
} from '../../repositories/types';
import { AppError } from './appErrors';

export function registerErrorHandler(
  error: FastifyError | Error,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  const correlationId = request.correlationId;

  if (error instanceof ZodError) {
    void reply.status(400).send({
      error: {
        code: 'VALIDATION_ERROR',
        message: error.issues[0]?.message ?? 'Invalid request payload',
        details: error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
        correlationId,
      },
    });
    return;
  }

  if (error instanceof AppError) {
    void reply.status(error.statusCode).send({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
        correlationId,
      },
    });
    return;
  }

  if (error instanceof RepoNotFoundError) {
    void reply.status(404).send({
      error: {
        code: error.code,
        message: error.message,
        correlationId,
      },
    });
    return;
  }

  if (error instanceof RepoConflictError) {
    void reply.status(409).send({
      error: {
        code: error.code,
        message: error.message,
        correlationId,
      },
    });
    return;
  }

  request.log.error({ err: error, correlationId }, 'Unhandled request error');
  void reply.status(500).send({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected internal error occurred.',
      correlationId,
    },
  });
}
