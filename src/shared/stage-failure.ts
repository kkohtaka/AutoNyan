import type { PubSub } from '@google-cloud/pubsub';
import {
  FailureNotificationDetails,
  publishFailureNotification,
} from './failure-notification';
import { logger } from './logger';
import { createErrorResponse, isPermanentError } from './parameter-parser';

export interface StageFailureOptions {
  /** The handler's name, recorded as the error response's context */
  context: string;
  /** Prefix of the "<label> error" log entry and the "<label> failed" rethrow */
  label: string;
}

export interface AcknowledgingStageFailureOptions extends StageFailureOptions {
  /**
   * How a permanent failure is acknowledged. Why the Pub/Sub client is a
   * caller-supplied factory: see the Shared Utilities Pattern in CLAUDE.md.
   */
  acknowledge:
    | {
        pubsub: () => PubSub;
        notification: Omit<FailureNotificationDetails, 'errorMessage'>;
      }
    // For the stage that delivers failure notifications: a notification about
    // its own failure would come back to it.
    | { notification: false };
}

// Overloads, which the core no-redeclare rule does not understand.
/* eslint-disable no-redeclare */
/**
 * Decide what a handler's failure means for the delivery that caused it
 *
 * The error is always logged. A permanent failure (isPermanentError) is
 * acknowledged when the stage passes `acknowledge`: a failure notification
 * is published (unless `notification` is false) and the returned message
 * goes on the handler's "skipped" result, so the delivery is not retried.
 * Every other failure, and every failure of a stage without `acknowledge`,
 * is rethrown wrapped so that the trigger's retry policy delivers the event
 * again.
 * @returns The "skipped" result message of an acknowledged permanent failure
 */
export async function handleStageFailure(
  error: unknown,
  options: AcknowledgingStageFailureOptions
): Promise<string>;
export async function handleStageFailure(
  error: unknown,
  options: StageFailureOptions
): Promise<never>;
export async function handleStageFailure(
  error: unknown,
  options: StageFailureOptions | AcknowledgingStageFailureOptions
): Promise<string> {
  const errorResponse = createErrorResponse(error, options.context);

  logger.error(`${options.label} error`, { error: errorResponse });

  if ('acknowledge' in options && isPermanentError(error)) {
    logger.warn('Skipping message (permanent failure, not retrying)', {
      error: errorResponse.error,
    });

    const { acknowledge } = options;
    if ('pubsub' in acknowledge) {
      const { stageName, ...subject } = acknowledge.notification;
      await publishFailureNotification(acknowledge.pubsub(), {
        stageName,
        errorMessage: errorResponse.error,
        ...subject,
      });
    }

    return `Skipped (permanent failure): ${errorResponse.error}`;
  }

  throw new Error(`${options.label} failed: ${errorResponse.error}`, {
    cause: error,
  });
}
/* eslint-enable no-redeclare */
