import { notificationDispatcher } from './index';
import { CloudEvent } from '@google-cloud/functions-framework';
import { MessagePublishedData } from '@google/events/cloud/pubsub/v1/MessagePublishedData';
import { ParameterParsingError, ValidationError } from 'autonyan-shared';

jest.mock('googleapis', () => ({
  google: {
    auth: {
      JWT: jest.fn(() => ({ mockJWTInstance: true })),
    },
    drive: jest.fn(),
    gmail: jest.fn(),
  },
}));

jest.mock('autonyan-shared', () => ({
  // Keep the real structured logger so stdout/stderr assertions exercise it.
  ...jest.requireActual('autonyan-shared'),
  createDriveAuth: jest.fn().mockResolvedValue({ mockDriveAuth: true }),
  parsePubSubEvent: jest.fn(),
  createErrorResponse: jest.fn((error: unknown, context: string) => ({
    error: error instanceof Error ? error.message : String(error),
    context,
    type: 'Error',
  })),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports, no-undef
const { parsePubSubEvent: mockParsePubSubEvent } = require('autonyan-shared');
// eslint-disable-next-line @typescript-eslint/no-require-imports, no-undef
const { createDriveAuth: mockCreateDriveAuth } = require('autonyan-shared');
// eslint-disable-next-line @typescript-eslint/no-require-imports, no-undef
const { google } = require('googleapis');

const MOCK_SA_KEY = JSON.stringify({
  client_email: 'test-sa@test-project.iam.gserviceaccount.com',
  private_key:
    '-----BEGIN RSA PRIVATE KEY-----\nMOCK_KEY\n-----END RSA PRIVATE KEY-----\n',
});

function decodeRawEmail(raw: string): string {
  return Buffer.from(raw, 'base64url').toString('utf8');
}

// Extracts and decodes the base64 body of the multipart/alternative part with
// the given Content-Type.
function extractMimePart(decodedEmail: string, contentType: string): string {
  const boundary = decodedEmail.match(/boundary="([^"]+)"/)?.[1] ?? '';
  const part =
    decodedEmail
      .split(`--${boundary}`)
      .find((p) => p.includes(`Content-Type: ${contentType}`)) ?? '';
  const bodyB64 = part.split('\r\n\r\n')[1]?.trim() ?? '';
  return Buffer.from(bodyB64, 'base64').toString('utf8');
}

// Builds an event in the shape the runtime actually delivers: the message body
// is a base64-encoded string on cloudEvent.data, and the PubSub attributes are
// at the top level on cloudEvent.attributes.
const buildEvent = (
  data: Record<string, unknown>,
  attributes: Record<string, string> = {}
): CloudEvent<MessagePublishedData> =>
  ({
    specversion: '1.0',
    id: 'test-event-id',
    source: 'test-source',
    type: 'google.cloud.pubsub.topic.v1.messagePublished',
    time: new Date().toISOString(),
    data: Buffer.from(JSON.stringify(data)).toString('base64'),
    attributes,
    message_id: 'test-message-id',
    publish_time: new Date().toISOString(),
  }) as unknown as CloudEvent<MessagePublishedData>;

describe('notificationDispatcher', () => {
  let mockPermissionsList: jest.Mock;
  let mockFilesGet: jest.Mock;
  let mockGmailSend: jest.Mock;
  let mockDrive: {
    permissions: { list: jest.Mock };
    files: { get: jest.Mock };
  };
  let mockGmail: { users: { messages: { send: jest.Mock } } };

  beforeEach(() => {
    jest.clearAllMocks();

    process.env.NOTIFICATION_SA_KEY = MOCK_SA_KEY;
    process.env.NOTIFICATION_FROM_EMAIL = 'noreply@example.com';

    mockPermissionsList = jest.fn();
    mockFilesGet = jest.fn();
    mockGmailSend = jest.fn().mockResolvedValue({ data: { id: 'msg-123' } });

    mockDrive = {
      permissions: { list: mockPermissionsList },
      files: { get: mockFilesGet },
    };
    mockGmail = { users: { messages: { send: mockGmailSend } } };

    google.drive.mockReturnValue(mockDrive);
    google.gmail.mockReturnValue(mockGmail);
  });

  afterEach(() => {
    delete process.env.NOTIFICATION_SA_KEY;
    delete process.env.NOTIFICATION_FROM_EMAIL;
    delete process.env.PROJECT_ID;
  });

  describe('success notification', () => {
    const successData = {
      firestoreDocId: 'doc-abc123',
      fileId: 'file-123',
      fileName: 'invoice.pdf',
      category: '請求書',
      confidence: 0.95,
      reasoning: 'Document contains invoice keywords',
      summary: 'This is a test invoice summary',
      destinationFolderId: 'dest-folder-id',
    };

    it('should send emails to destination folder viewers', async () => {
      mockParsePubSubEvent.mockReturnValue({ data: successData });

      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: [
            { emailAddress: 'user1@example.com', role: 'reader', type: 'user' },
            { emailAddress: 'user2@example.com', role: 'writer', type: 'user' },
            { type: 'anyone', role: 'reader' },
          ],
        },
      });

      const event = buildEvent(successData, {
        operation: 'success-notification',
        fileId: 'file-123',
      });
      await notificationDispatcher(event);

      expect(mockPermissionsList).toHaveBeenCalledWith({
        fileId: 'dest-folder-id',
        fields: 'permissions(emailAddress,role,type)',
        supportsAllDrives: true,
      });

      expect(mockGmailSend).toHaveBeenCalledTimes(2);

      const firstCallRaw = mockGmailSend.mock.calls[0][0].requestBody
        .raw as string;
      const firstEmailDecoded = decodeRawEmail(firstCallRaw);
      expect(firstEmailDecoded).toContain('To: user1@example.com');
      expect(firstEmailDecoded).toContain('From: noreply@example.com');

      // Subject is encoded in RFC 2047 encoded-word format; decode the base64 part
      const subjectLine =
        firstEmailDecoded
          .split('\r\n')
          .find((l: string) => l.startsWith('Subject:')) || '';
      const subjectB64 =
        subjectLine.match(/=\?UTF-8\?B\?([^?]+)\?=/)?.[1] || '';
      const subject = Buffer.from(subjectB64, 'base64').toString('utf8');
      expect(subject).toContain('[AutoNyan][請求書]');

      expect(firstEmailDecoded).toContain(
        'Content-Type: multipart/alternative'
      );

      const textPart = extractMimePart(firstEmailDecoded, 'text/plain');
      expect(textPart).toContain('請求書');
      expect(textPart).toContain(
        'https://drive.google.com/file/d/file-123/view'
      );
      expect(textPart).toContain(
        'https://drive.google.com/drive/folders/dest-folder-id'
      );

      const htmlPart = extractMimePart(firstEmailDecoded, 'text/html');
      expect(htmlPart).toContain(
        'href="https://drive.google.com/file/d/file-123/view"'
      );
      expect(htmlPart).toContain(
        'href="https://drive.google.com/drive/folders/dest-folder-id"'
      );

      expect(google.auth.JWT).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'test-sa@test-project.iam.gserviceaccount.com',
          scopes: ['https://www.googleapis.com/auth/gmail.send'],
          subject: 'noreply@example.com',
        })
      );
    });

    it('should carry the renamed and original file names into the email', async () => {
      const renamedData = {
        ...successData,
        fileName: '2024-01-31_請求書.pdf',
        originalFileName: 'invoice.pdf',
      };
      mockParsePubSubEvent.mockReturnValue({ data: renamedData });

      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: [
            { emailAddress: 'user1@example.com', role: 'reader', type: 'user' },
          ],
        },
      });

      const event = buildEvent(renamedData, {
        operation: 'success-notification',
        fileId: 'file-123',
      });
      await notificationDispatcher(event);

      const decoded = decodeRawEmail(
        mockGmailSend.mock.calls[0][0].requestBody.raw as string
      );
      const textPart = extractMimePart(decoded, 'text/plain');
      expect(textPart).toContain('ファイル「2024-01-31_請求書.pdf」');
      expect(textPart).toContain('元のファイル名: invoice.pdf');
    });

    it('should send emails to Shared Drive organizers and fileOrganizers', async () => {
      mockParsePubSubEvent.mockReturnValue({ data: successData });

      // Shared Drive members never have the My Drive `owner`/`reader` roles.
      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: [
            {
              emailAddress: 'organizer@example.com',
              role: 'organizer',
              type: 'user',
            },
            {
              emailAddress: 'manager@example.com',
              role: 'fileOrganizer',
              type: 'user',
            },
          ],
        },
      });

      const event = buildEvent(successData, {
        operation: 'success-notification',
        fileId: 'file-123',
      });
      await notificationDispatcher(event);

      expect(mockGmailSend).toHaveBeenCalledTimes(2);
      const recipients = mockGmailSend.mock.calls.map((c) =>
        decodeRawEmail(c[0].requestBody.raw as string)
      );
      expect(recipients[0]).toContain('To: organizer@example.com');
      expect(recipients[1]).toContain('To: manager@example.com');
    });

    it('should not send notifications to service account collaborators', async () => {
      mockParsePubSubEvent.mockReturnValue({ data: successData });

      // The pipeline service accounts are shared on the destination folder as
      // `user`/`writer` collaborators. Their gserviceaccount.com addresses are
      // not real mailboxes and must be excluded from notification recipients.
      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: [
            { emailAddress: 'human@example.com', role: 'writer', type: 'user' },
            {
              emailAddress:
                'staging-text-vision-proc@test-project.iam.gserviceaccount.com',
              role: 'writer',
              type: 'user',
            },
            {
              emailAddress:
                'github-actions-terraform@test-project.iam.gserviceaccount.com',
              role: 'writer',
              type: 'user',
            },
          ],
        },
      });

      const event = buildEvent(successData, {
        operation: 'success-notification',
        fileId: 'file-123',
      });
      await notificationDispatcher(event);

      expect(mockGmailSend).toHaveBeenCalledTimes(1);
      const decoded = decodeRawEmail(
        mockGmailSend.mock.calls[0][0].requestBody.raw as string
      );
      expect(decoded).toContain('To: human@example.com');
      expect(decoded).not.toContain('gserviceaccount.com');
    });

    it('should skip email sending when NOTIFICATION_SA_KEY is not set', async () => {
      delete process.env.NOTIFICATION_SA_KEY;
      mockParsePubSubEvent.mockReturnValue({ data: successData });

      const event = buildEvent(successData, {
        operation: 'success-notification',
        fileId: 'file-123',
      });
      await notificationDispatcher(event);

      expect(mockPermissionsList).not.toHaveBeenCalled();
      expect(mockGmailSend).not.toHaveBeenCalled();
    });

    it('should log warning and not send email when no viewers found', async () => {
      mockParsePubSubEvent.mockReturnValue({ data: successData });

      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: [{ type: 'anyone', role: 'reader' }],
        },
      });

      const consoleSpy = jest
        .spyOn(process.stdout, 'write')
        .mockImplementation(() => true);

      const event = buildEvent(successData, {
        operation: 'success-notification',
        fileId: 'file-123',
      });
      await notificationDispatcher(event);

      expect(mockGmailSend).not.toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('No email addresses found')
      );

      consoleSpy.mockRestore();
    });
  });

  describe('failure notification', () => {
    it('should send to Shared Drive organizers when there is no owner', async () => {
      const failureData = {
        folderId: 'shared-drive-folder',
        stageName: 'doc-processor',
        errorMessage: 'Invalid file data',
      };

      mockParsePubSubEvent.mockReturnValue({ data: failureData });

      // Shared Drive: humans are `organizer`, never `owner`; writers are SAs.
      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: [
            {
              emailAddress: 'organizer@example.com',
              role: 'organizer',
              type: 'user',
            },
            { emailAddress: 'sa@example.com', role: 'writer', type: 'user' },
          ],
        },
      });

      const event = buildEvent(failureData, {
        operation: 'failure-notification',
      });
      await notificationDispatcher(event);

      expect(mockGmailSend).toHaveBeenCalledTimes(1);
      const decoded = decodeRawEmail(
        mockGmailSend.mock.calls[0][0].requestBody.raw as string
      );
      expect(decoded).toContain('To: organizer@example.com');
    });

    it('should link the failure email to the Cloud Logging entries of its event', async () => {
      process.env.PROJECT_ID = 'test-project';
      const failureData = {
        folderId: 'shared-drive-folder',
        stageName: 'doc-processor',
        errorMessage: 'Invalid file data',
        eventId: 'event-123',
      };

      mockParsePubSubEvent.mockReturnValue({ data: failureData });
      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: [
            {
              emailAddress: 'organizer@example.com',
              role: 'organizer',
              type: 'user',
            },
          ],
        },
      });

      const event = buildEvent(failureData, {
        operation: 'failure-notification',
      });
      await notificationDispatcher(event);

      expect(mockGmailSend).toHaveBeenCalledTimes(1);
      const decoded = decodeRawEmail(
        mockGmailSend.mock.calls[0][0].requestBody.raw as string
      );
      const html = extractMimePart(decoded, 'text/html');
      expect(html).toContain('event-123');
      expect(html).toContain(
        'href="https://console.cloud.google.com/logs/query;query=labels.event_id%3D%22event-123%22%0Atimestamp%3E%3D%22'
      );
      expect(html).toContain('?project=test-project"');
    });

    it('should exclude service account organizers from failure notifications', async () => {
      const failureData = {
        folderId: 'shared-drive-folder',
        stageName: 'doc-processor',
        errorMessage: 'Invalid file data',
      };

      mockParsePubSubEvent.mockReturnValue({ data: failureData });

      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: [
            {
              emailAddress: 'organizer@example.com',
              role: 'organizer',
              type: 'user',
            },
            {
              emailAddress:
                'staging-doc-processor@test-project.iam.gserviceaccount.com',
              role: 'organizer',
              type: 'user',
            },
          ],
        },
      });

      const event = buildEvent(failureData, {
        operation: 'failure-notification',
      });
      await notificationDispatcher(event);

      expect(mockGmailSend).toHaveBeenCalledTimes(1);
      const decoded = decodeRawEmail(
        mockGmailSend.mock.calls[0][0].requestBody.raw as string
      );
      expect(decoded).toContain('To: organizer@example.com');
      expect(decoded).not.toContain('gserviceaccount.com');
    });

    it('should look up parents from fileId and send to owner', async () => {
      const failureData = {
        fileId: 'file-456',
        fileName: 'broken.pdf',
        stageName: 'doc-processor',
        errorMessage: 'Invalid file data',
      };

      mockParsePubSubEvent.mockReturnValue({ data: failureData });

      mockFilesGet.mockResolvedValue({
        data: { parents: ['parent-folder-id'] },
      });

      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: [
            { emailAddress: 'owner@example.com', role: 'owner', type: 'user' },
          ],
        },
      });

      const event = buildEvent(failureData, {
        operation: 'failure-notification',
        fileId: 'file-456',
      });
      await notificationDispatcher(event);

      expect(mockCreateDriveAuth).toHaveBeenCalledTimes(2);
      expect(mockCreateDriveAuth).toHaveBeenCalledWith([
        'https://www.googleapis.com/auth/drive.readonly',
      ]);
      expect(mockFilesGet).toHaveBeenCalledWith({
        fileId: 'file-456',
        fields: 'parents',
        supportsAllDrives: true,
      });

      expect(mockPermissionsList).toHaveBeenCalledWith({
        fileId: 'parent-folder-id',
        fields: 'permissions(emailAddress,role,type)',
        supportsAllDrives: true,
      });

      expect(mockGmailSend).toHaveBeenCalledTimes(1);
      expect(mockGmailSend).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'me',
          requestBody: expect.objectContaining({ raw: expect.any(String) }),
        })
      );

      const raw = mockGmailSend.mock.calls[0][0].requestBody.raw as string;
      const decoded = decodeRawEmail(raw);
      expect(decoded).toContain('To: owner@example.com');

      const subjectLine =
        decoded.split('\r\n').find((l) => l.startsWith('Subject:')) || '';
      const subjectB64 =
        subjectLine.match(/=\?UTF-8\?B\?([^?]+)\?=/)?.[1] || '';
      const subject = Buffer.from(subjectB64, 'base64').toString('utf8');
      expect(subject).toContain('ドキュメント処理失敗');

      const textPart = extractMimePart(decoded, 'text/plain');
      expect(textPart).toContain('doc-processor');
      expect(textPart).toContain(
        'https://drive.google.com/file/d/file-456/view'
      );

      const htmlPart = extractMimePart(decoded, 'text/html');
      expect(htmlPart).toContain(
        'href="https://drive.google.com/file/d/file-456/view"'
      );
    });

    it('should use folderId directly when no fileId is provided', async () => {
      const failureData = {
        folderId: 'scan-folder-id',
        stageName: 'drive-scanner',
        errorMessage: 'Folder not found',
      };

      mockParsePubSubEvent.mockReturnValue({ data: failureData });

      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: [
            { emailAddress: 'owner@example.com', role: 'owner', type: 'user' },
          ],
        },
      });

      const event = buildEvent(failureData, {
        operation: 'failure-notification',
      });
      await notificationDispatcher(event);

      expect(mockFilesGet).not.toHaveBeenCalled();

      expect(mockPermissionsList).toHaveBeenCalledWith({
        fileId: 'scan-folder-id',
        fields: 'permissions(emailAddress,role,type)',
        supportsAllDrives: true,
      });

      expect(mockGmailSend).toHaveBeenCalledTimes(1);
    });

    it('should log warning when no owner found', async () => {
      const failureData = {
        fileId: 'file-789',
        stageName: 'text-vision-processor',
        errorMessage: 'Vision API error',
      };

      mockParsePubSubEvent.mockReturnValue({ data: failureData });

      mockFilesGet.mockResolvedValue({
        data: { parents: ['folder-id'] },
      });

      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: [
            {
              emailAddress: 'reader@example.com',
              role: 'reader',
              type: 'user',
            },
          ],
        },
      });

      const consoleSpy = jest
        .spyOn(process.stdout, 'write')
        .mockImplementation(() => true);

      const event = buildEvent(failureData, {
        operation: 'failure-notification',
        fileId: 'file-789',
      });
      await notificationDispatcher(event);

      expect(mockGmailSend).not.toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('No owner or organizer found')
      );

      consoleSpy.mockRestore();
    });

    it('should skip email sending when NOTIFICATION_SA_KEY is not set', async () => {
      delete process.env.NOTIFICATION_SA_KEY;
      const failureData = {
        fileId: 'file-456',
        stageName: 'doc-processor',
        errorMessage: 'Some error',
      };
      mockParsePubSubEvent.mockReturnValue({ data: failureData });

      const event = buildEvent(failureData, {
        operation: 'failure-notification',
      });
      await notificationDispatcher(event);

      expect(mockFilesGet).not.toHaveBeenCalled();
      expect(mockGmailSend).not.toHaveBeenCalled();
    });

    it('should warn when no fileId or folderId is provided', async () => {
      const failureData = {
        stageName: 'text-firebase-writer',
        errorMessage: 'Firestore error',
      };
      mockParsePubSubEvent.mockReturnValue({ data: failureData });

      const consoleSpy = jest
        .spyOn(process.stdout, 'write')
        .mockImplementation(() => true);

      const event = buildEvent(failureData, {
        operation: 'failure-notification',
      });
      await notificationDispatcher(event);

      expect(mockGmailSend).not.toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('No fileId or folderId available')
      );

      consoleSpy.mockRestore();
    });
  });

  describe('calendar notification', () => {
    const calendarData = {
      firestoreDocId: 'doc-abc123',
      fileId: 'file-123',
      fileName: '5月号学級通信.pdf',
      categoryFolderId: 'category-folder-id',
      category: '学校',
      registeredEvents: [
        { title: '遠足', date: '2026-05-16', confidence: 0.9 },
        {
          title: '保護者会',
          date: '2026-05-20',
          startTime: '14:00',
          endTime: '15:30',
          location: '体育館',
          confidence: 0.95,
        },
      ],
      droppedEvents: [
        { title: '未確定の行事', date: '2026-05-25', confidence: 0.4 },
      ],
      truncated: false,
    };

    it('should send exactly one mail per document to the category folder members', async () => {
      mockParsePubSubEvent.mockReturnValue({ data: calendarData });

      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: [
            {
              emailAddress: 'parent@example.com',
              role: 'writer',
              type: 'user',
            },
            {
              emailAddress: 'sa@test-project.iam.gserviceaccount.com',
              role: 'writer',
              type: 'user',
            },
          ],
        },
      });

      const event = buildEvent(calendarData, {
        operation: 'calendar-notification',
        fileId: 'file-123',
      });
      await notificationDispatcher(event);

      expect(mockPermissionsList).toHaveBeenCalledWith({
        fileId: 'category-folder-id',
        fields: 'permissions(emailAddress,role,type)',
        supportsAllDrives: true,
      });

      // Two events, one mail.
      expect(mockGmailSend).toHaveBeenCalledTimes(1);

      const decoded = decodeRawEmail(
        mockGmailSend.mock.calls[0][0].requestBody.raw as string
      );
      expect(decoded).toContain('To: parent@example.com');

      const text = extractMimePart(decoded, 'text/plain');
      expect(text).toContain('遠足');
      expect(text).toContain('保護者会');
      expect(text).toContain('未確定の行事');
    });

    it('should send nothing when the watched folder has no human members', async () => {
      mockParsePubSubEvent.mockReturnValue({ data: calendarData });

      mockPermissionsList.mockResolvedValue({ data: { permissions: [] } });

      await notificationDispatcher(
        buildEvent(calendarData, { operation: 'calendar-notification' })
      );

      expect(mockGmailSend).not.toHaveBeenCalled();
    });

    it('should skip sending when no service account key is configured', async () => {
      delete process.env.NOTIFICATION_SA_KEY;
      mockParsePubSubEvent.mockReturnValue({ data: calendarData });

      await notificationDispatcher(
        buildEvent(calendarData, { operation: 'calendar-notification' })
      );

      expect(mockPermissionsList).not.toHaveBeenCalled();
      expect(mockGmailSend).not.toHaveBeenCalled();
    });
  });

  describe('re-organization notification', () => {
    const reorganizationData = {
      folderId: 'changed-folder-id',
      folderPath: ['請求書'],
      items: [
        {
          fileId: 'file-1',
          previousFileName: '20260115_ネコ商会.pdf',
          fileName: '2026-01_ネコ商会.pdf',
        },
        {
          fileId: 'file-2',
          previousFileName: '2026-02_イヌ商事.pdf',
          fileName: '2026-02_イヌ商事.pdf',
          movedToPath: ['請求書', '取引先A'],
        },
      ],
      failedCount: 0,
    };

    it('should send one mail listing every file to the members of the changed folder', async () => {
      mockParsePubSubEvent.mockReturnValue({ data: reorganizationData });

      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: [
            {
              emailAddress: 'member@example.com',
              role: 'writer',
              type: 'user',
            },
            {
              emailAddress: 'sa@test-project.iam.gserviceaccount.com',
              role: 'fileOrganizer',
              type: 'user',
            },
          ],
        },
      });

      await notificationDispatcher(
        buildEvent(reorganizationData, {
          operation: 'reorganization-notification',
          folderId: 'changed-folder-id',
        })
      );

      expect(mockPermissionsList).toHaveBeenCalledWith({
        fileId: 'changed-folder-id',
        fields: 'permissions(emailAddress,role,type)',
        supportsAllDrives: true,
      });

      // Two files, one mail.
      expect(mockGmailSend).toHaveBeenCalledTimes(1);

      const decoded = decodeRawEmail(
        mockGmailSend.mock.calls[0][0].requestBody.raw as string
      );
      expect(decoded).toContain('To: member@example.com');

      const text = extractMimePart(decoded, 'text/plain');
      expect(text).toContain('20260115_ネコ商会.pdf → 2026-01_ネコ商会.pdf');
      expect(text).toContain('請求書/取引先A');
    });

    it('should send nothing when the folder has no human members', async () => {
      mockParsePubSubEvent.mockReturnValue({ data: reorganizationData });
      mockPermissionsList.mockResolvedValue({ data: { permissions: [] } });

      await notificationDispatcher(
        buildEvent(reorganizationData, {
          operation: 'reorganization-notification',
        })
      );

      expect(mockGmailSend).not.toHaveBeenCalled();
    });

    it('should skip sending when no service account key is configured', async () => {
      delete process.env.NOTIFICATION_SA_KEY;
      mockParsePubSubEvent.mockReturnValue({ data: reorganizationData });

      await notificationDispatcher(
        buildEvent(reorganizationData, {
          operation: 'reorganization-notification',
        })
      );

      expect(mockPermissionsList).not.toHaveBeenCalled();
      expect(mockGmailSend).not.toHaveBeenCalled();
    });
  });

  describe('failure handling', () => {
    const successData = {
      fileId: 'file-123',
      fileName: 'invoice.pdf',
      destinationFolderId: 'dest-folder-id',
    };

    it('should acknowledge a body that cannot be parsed instead of retrying it', async () => {
      mockParsePubSubEvent.mockImplementation(() => {
        throw new ParameterParsingError('Failed to parse PubSub CloudEvent');
      });

      await expect(
        notificationDispatcher(
          buildEvent({}, { operation: 'success-notification' })
        )
      ).resolves.toBeUndefined();
      expect(mockGmailSend).not.toHaveBeenCalled();
    });

    it('should acknowledge a validation failure instead of retrying it', async () => {
      mockParsePubSubEvent.mockImplementation(() => {
        throw new ValidationError('CloudEvent data is required');
      });

      await expect(
        notificationDispatcher(
          buildEvent({}, { operation: 'success-notification' })
        )
      ).resolves.toBeUndefined();
    });

    it('should still retry a transient failure', async () => {
      mockParsePubSubEvent.mockReturnValue({ data: successData });
      mockPermissionsList.mockRejectedValue(new Error('Drive unavailable'));

      await expect(
        notificationDispatcher(
          buildEvent(successData, { operation: 'success-notification' })
        )
      ).rejects.toThrow('Notification dispatcher failed: Drive unavailable');
    });

    it('should still retry an unparseable NOTIFICATION_SA_KEY, a deployment mistake', async () => {
      process.env.NOTIFICATION_SA_KEY = 'not json';
      mockParsePubSubEvent.mockReturnValue({ data: successData });

      await expect(
        notificationDispatcher(
          buildEvent(successData, { operation: 'success-notification' })
        )
      ).rejects.toThrow(
        'Notification dispatcher failed: NOTIFICATION_SA_KEY is not valid JSON'
      );
      expect(mockGmailSend).not.toHaveBeenCalled();
    });
  });

  describe('delivery to several recipients', () => {
    const successData = {
      firestoreDocId: 'doc-abc123',
      fileId: 'file-123',
      fileName: 'invoice.pdf',
      category: '請求書',
      confidence: 0.95,
      reasoning: 'Document contains invoice keywords',
      summary: 'This is a test invoice summary',
      destinationFolderId: 'dest-folder-id',
    };
    const event = () =>
      buildEvent(successData, { operation: 'success-notification' });
    const recipientOf = (call: unknown[]) =>
      decodeRawEmail(
        (call[0] as { requestBody: { raw: string } }).requestBody.raw
      )
        .split('\r\n')
        .find((l) => l.startsWith('To: '));

    let stdout: jest.SpyInstance;

    beforeEach(() => {
      mockParsePubSubEvent.mockReturnValue({ data: successData });
      mockPermissionsList.mockResolvedValue({
        data: {
          permissions: ['a', 'b', 'c'].map((n) => ({
            emailAddress: `${n}@example.com`,
            role: 'reader',
            type: 'user',
          })),
        },
      });
      stdout = jest
        .spyOn(process.stdout, 'write')
        .mockImplementation(() => true);
    });

    afterEach(() => stdout.mockRestore());

    const logged = () =>
      stdout.mock.calls.map(
        (c) => JSON.parse(String(c[0])) as Record<string, unknown>
      );

    it('should continue past a failed recipient and not retry when another received the mail', async () => {
      mockGmailSend
        .mockResolvedValueOnce({ data: { id: '1' } })
        .mockRejectedValueOnce(new Error('Gmail 500'))
        .mockResolvedValueOnce({ data: { id: '3' } });

      await expect(notificationDispatcher(event())).resolves.toBeUndefined();

      expect(mockGmailSend.mock.calls.map(recipientOf)).toEqual([
        'To: a@example.com',
        'To: b@example.com',
        'To: c@example.com',
      ]);
      expect(logged()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            severity: 'WARNING',
            message: 'Failed to send success notification to 1 of 3 recipients',
            failedRecipients: [
              { recipient: 'b@example.com', error: 'Gmail 500' },
            ],
          }),
          expect.objectContaining({
            message: 'Sent success notification',
            recipientCount: 2,
          }),
        ])
      );
    });

    it('should retry when every recipient failed', async () => {
      mockGmailSend.mockRejectedValue(new Error('Gmail 503'));

      await expect(notificationDispatcher(event())).rejects.toThrow(
        'Notification dispatcher failed: Gmail 503'
      );

      expect(mockGmailSend).toHaveBeenCalledTimes(3);
      expect(logged()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: 'Failed to send success notification to 3 of 3 recipients',
          }),
        ])
      );
      expect(logged()).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ message: 'Sent success notification' }),
        ])
      );
    });
  });

  describe('unknown operation', () => {
    it('should treat an event without attributes as an unknown operation', async () => {
      const data = { someField: 'value' };
      mockParsePubSubEvent.mockReturnValue({ data });

      const consoleSpy = jest
        .spyOn(process.stdout, 'write')
        .mockImplementation(() => true);

      // Event with no top-level attributes at all (operation cannot be resolved)
      const event = buildEvent(data);
      delete (event as unknown as { attributes?: unknown }).attributes;
      await notificationDispatcher(event);

      expect(mockGmailSend).not.toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Unknown notification operation')
      );

      consoleSpy.mockRestore();
    });

    it('should log warning for unknown operation and return', async () => {
      const data = { someField: 'value' };
      mockParsePubSubEvent.mockReturnValue({ data });

      const consoleSpy = jest
        .spyOn(process.stdout, 'write')
        .mockImplementation(() => true);

      const event = buildEvent(data, { operation: 'unknown-operation' });
      await notificationDispatcher(event);

      expect(mockGmailSend).not.toHaveBeenCalled();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('"operation":"unknown-operation"')
      );

      consoleSpy.mockRestore();
    });
  });
});
