import type { PubSub } from '@google-cloud/pubsub';
import {
  handleStageFailure,
  logger,
  PermanentError,
  ValidationError,
} from './index';

describe('handleStageFailure', () => {
  const originalTopic = process.env.NOTIFICATION_TOPIC;
  let publishMessage: jest.Mock;
  let pubsub: PubSub;
  let createPubSub: jest.Mock;
  let error: jest.SpyInstance;
  let warn: jest.SpyInstance;

  const acknowledge = () => ({
    pubsub: createPubSub,
    notification: {
      stageName: 'my-stage',
      fileId: 'file-1',
      fileName: 'doc.pdf',
    },
  });

  beforeEach(() => {
    publishMessage = jest.fn().mockResolvedValue('message-id');
    pubsub = {
      topic: jest.fn().mockReturnValue({ publishMessage }),
    } as unknown as PubSub;
    createPubSub = jest.fn().mockReturnValue(pubsub);
    error = jest.spyOn(logger, 'error').mockImplementation(() => {});
    warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    process.env.NOTIFICATION_TOPIC = 'notification-trigger';
  });

  afterEach(() => {
    if (originalTopic === undefined) {
      delete process.env.NOTIFICATION_TOPIC;
    } else {
      process.env.NOTIFICATION_TOPIC = originalTopic;
    }
    jest.restoreAllMocks();
  });

  it('acknowledges a permanent failure: logs, notifies and returns the skip message', async () => {
    const failure = new PermanentError('bad input');

    const message = await handleStageFailure(failure, {
      context: 'myStage',
      label: 'My stage',
      acknowledge: acknowledge(),
    });

    expect(message).toBe('Skipped (permanent failure): bad input');
    expect(error).toHaveBeenCalledWith('My stage error', {
      error: { error: 'bad input', context: 'myStage', type: 'PermanentError' },
    });
    expect(warn).toHaveBeenCalledWith(
      'Skipping message (permanent failure, not retrying)',
      { error: 'bad input' }
    );
    expect(createPubSub).toHaveBeenCalledTimes(1);
    expect(pubsub.topic).toHaveBeenCalledWith('notification-trigger');
    expect(publishMessage).toHaveBeenCalledWith({
      json: {
        stageName: 'my-stage',
        errorMessage: 'bad input',
        fileId: 'file-1',
        fileName: 'doc.pdf',
      },
      attributes: { operation: 'failure-notification', fileId: 'file-1' },
    });
  });

  it('still acknowledges a permanent failure when the notification publish fails', async () => {
    publishMessage.mockRejectedValueOnce(new Error('publish failed'));

    await expect(
      handleStageFailure(new ValidationError('missing field'), {
        context: 'myStage',
        label: 'My stage',
        acknowledge: acknowledge(),
      })
    ).resolves.toBe('Skipped (permanent failure): missing field');

    expect(warn).toHaveBeenCalledWith(
      'Failed to publish failure notification',
      expect.objectContaining({ error: expect.any(Error) })
    );
  });

  it('acknowledges a permanent failure without notifying when the stage asks for no notification', async () => {
    const message = await handleStageFailure(new ValidationError('bad body'), {
      context: 'myStage',
      label: 'My stage',
      acknowledge: { notification: false },
    });

    expect(message).toBe('Skipped (permanent failure): bad body');
    expect(warn).toHaveBeenCalledWith(
      'Skipping message (permanent failure, not retrying)',
      { error: 'bad body' }
    );
    expect(createPubSub).not.toHaveBeenCalled();
  });

  it('rethrows a transient failure even when the stage asks for no notification', async () => {
    await expect(
      handleStageFailure(new Error('network down'), {
        context: 'myStage',
        label: 'My stage',
        acknowledge: { notification: false },
      })
    ).rejects.toThrow('My stage failed: network down');
  });

  it('rethrows a transient failure wrapped, without notifying', async () => {
    const failure = new Error('network down');

    const thrown = await handleStageFailure(failure, {
      context: 'myStage',
      label: 'My stage',
      acknowledge: acknowledge(),
    }).catch((e: unknown) => e);

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe('My stage failed: network down');
    expect((thrown as Error).cause).toBe(failure);
    expect(error).toHaveBeenCalledWith('My stage error', {
      error: { error: 'network down', context: 'myStage', type: 'Error' },
    });
    expect(warn).not.toHaveBeenCalled();
    expect(createPubSub).not.toHaveBeenCalled();
  });

  it('rethrows even a permanent failure when the stage does not acknowledge', async () => {
    const failure = new ValidationError('missing field');

    await expect(
      handleStageFailure(failure, { context: 'myStage', label: 'My stage' })
    ).rejects.toThrow('My stage failed: missing field');

    expect(error).toHaveBeenCalledWith('My stage error', {
      error: {
        error: 'missing field',
        context: 'myStage',
        type: 'ValidationError',
      },
    });
    expect(warn).not.toHaveBeenCalled();
  });
});
