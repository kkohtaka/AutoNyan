import { CloudEvent } from '@google-cloud/functions-framework';
import { MessagePublishedData } from '@google/events/cloud/pubsub/v1/MessagePublishedData';
import {
  ConfigurationError,
  handleStageFailure,
  parsePubSubEvent,
  createDriveAuth,
  logger,
  renderSuccessEmail,
  renderFailureEmail,
  renderCalendarEmail,
  renderReorganizationEmail,
  ReorganizationNotification,
  RenderedEmail,
  withEventContext,
  CalendarNotification,
  FailureNotification,
  Operation,
  SuccessNotification,
} from 'autonyan-shared';
import { google } from 'googleapis';

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
}

// Roles that receive success notifications. Includes Shared Drive roles
// (organizer, fileOrganizer) alongside the My Drive roles, since members of a
// Shared Drive never have the My Drive `owner`/`reader` roles.
const NOTIFY_VIEWER_ROLES = [
  'reader',
  'commenter',
  'writer',
  'fileOrganizer',
  'organizer',
  'owner',
];

// Roles treated as the responsible owner of a folder for failure
// notifications. Shared Drives have no `owner`; `organizer` is the equivalent.
const FOLDER_OWNER_ROLES = ['owner', 'organizer'];

// Pipeline service accounts are shared on the Drive folders as `user`-type
// collaborators (see scripts/share-drive-folders.ts) so the functions can
// read/write them. Their `*.gserviceaccount.com` addresses are not real
// mailboxes — the domain has no MX records — so sending notifications to them
// bounces with NXDOMAIN. They must never be treated as notification recipients.
function isServiceAccountEmail(email: string): boolean {
  return email.toLowerCase().endsWith('.gserviceaccount.com');
}

// A static boundary is safe here: both parts are single-line base64 bodies,
// and the base64 alphabet contains no '-', so a body line can never match a
// '--boundary' delimiter.
const MULTIPART_BOUNDARY = 'autonyan-multipart-boundary';

function buildRfc2822Email(
  from: string,
  to: string,
  email: RenderedEmail
): string {
  const encodedSubject = `=?UTF-8?B?${Buffer.from(email.subject).toString('base64')}?=`;
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${MULTIPART_BOUNDARY}"`,
    '',
    `--${MULTIPART_BOUNDARY}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(email.text).toString('base64'),
    `--${MULTIPART_BOUNDARY}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(email.html).toString('base64'),
    `--${MULTIPART_BOUNDARY}--`,
  ].join('\r\n');
}

async function sendEmail(
  to: string,
  email: RenderedEmail,
  fromEmail: string,
  saKey: ServiceAccountKey
): Promise<void> {
  // Use Domain-Wide Delegation to impersonate the Workspace user
  const auth = new google.auth.JWT({
    email: saKey.client_email,
    key: saKey.private_key,
    scopes: ['https://www.googleapis.com/auth/gmail.send'],
    subject: fromEmail,
  });

  const gmail = google.gmail({ version: 'v1', auth });
  const rawEmail = buildRfc2822Email(fromEmail, to, email);
  const encodedEmail = Buffer.from(rawEmail).toString('base64url');

  await gmail.users.messages.send({
    userId: 'me',
    requestBody: { raw: encodedEmail },
  });
}

// Resolve notification recipients from a Drive folder's collaborators.
async function listFolderRecipients(
  // Undefined only for a calendar notification whose request carried no
  // folder; Drive then rejects the lookup.
  folderId: string | undefined,
  roles: string[]
): Promise<string[]> {
  const auth = await createDriveAuth([
    'https://www.googleapis.com/auth/drive.readonly',
  ]);
  const drive = google.drive({ version: 'v3', auth });

  const permissionsResponse = await drive.permissions.list({
    fileId: folderId,
    fields: 'permissions(emailAddress,role,type)',
    supportsAllDrives: true,
  });

  const permissions = permissionsResponse.data.permissions || [];
  return permissions
    .filter(
      (p) =>
        p.type === 'user' &&
        p.role !== undefined &&
        p.role !== null &&
        roles.includes(p.role) &&
        p.emailAddress &&
        !isServiceAccountEmail(p.emailAddress)
    )
    .map((p) => p.emailAddress as string);
}

/**
 * How one notification operation is delivered. Every operation goes through
 * deliverNotification; a route supplies only what differs between them.
 */
interface NotificationRoute<T> {
  // Names the mail in the warning logged when no credential is configured.
  kind: string;
  // Resolves the recipients, logging its own warning when there are none.
  recipients: (data: T) => Promise<string[]>;
  render: (data: T) => RenderedEmail;
  // The completion log entry.
  sentLog: (
    data: T,
    recipientCount: number,
    email: RenderedEmail
  ) => { message: string; fields: Record<string, unknown> };
}

// Collaborators of a folder, or none with a warning naming the folder.
async function folderRecipients(
  folderId: string | undefined,
  roles: string[],
  warning: string,
  folderField: string
): Promise<string[]> {
  const emailAddresses = await listFolderRecipients(folderId, roles);
  if (emailAddresses.length === 0) {
    logger.warn(warning, { [folderField]: folderId });
  }
  return emailAddresses;
}

const successRoute: NotificationRoute<SuccessNotification> = {
  kind: 'success',
  recipients: (data) =>
    folderRecipients(
      data.destinationFolderId,
      NOTIFY_VIEWER_ROLES,
      'No email addresses found for destination folder',
      'destinationFolderId'
    ),
  render: renderSuccessEmail,
  sentLog: (data, recipientCount, email) => ({
    message: 'Sent success notification',
    fields: { recipientCount, fileName: data.fileName, subject: email.subject },
  }),
};

const calendarRoute: NotificationRoute<CalendarNotification> = {
  kind: 'calendar',
  recipients: (data) =>
    folderRecipients(
      data.categoryFolderId,
      NOTIFY_VIEWER_ROLES,
      'No email addresses found for category folder',
      'categoryFolderId'
    ),
  // One mail per document, however many events it produced.
  render: renderCalendarEmail,
  sentLog: (data, recipientCount, email) => ({
    message: 'Sent calendar notification',
    fields: {
      recipientCount,
      fileName: data.fileName,
      registeredCount: data.registeredEvents.length,
      subject: email.subject,
    },
  }),
};

const reorganizationRoute: NotificationRoute<ReorganizationNotification> = {
  kind: 're-organization',
  // Addressed by the folder whose rule or subfolders changed, so one batch
  // is one mail even when its files ended up in several subfolders.
  recipients: (data) =>
    folderRecipients(
      data.folderId,
      NOTIFY_VIEWER_ROLES,
      'No email addresses found for re-organized folder',
      'folderId'
    ),
  render: renderReorganizationEmail,
  sentLog: (data, recipientCount, email) => ({
    message: 'Sent re-organization notification',
    fields: {
      recipientCount,
      fileCount: data.items.length,
      subject: email.subject,
    },
  }),
};

const failureRoute: NotificationRoute<FailureNotification> = {
  kind: 'failure',
  // The owners of the folder the failed file sits in, or of the folder the
  // failure concerns.
  recipients: async (data) => {
    const auth = await createDriveAuth([
      'https://www.googleapis.com/auth/drive.readonly',
    ]);
    const drive = google.drive({ version: 'v3', auth });

    let lookupFolderId: string | undefined;

    if (data.fileId) {
      const fileResponse = await drive.files.get({
        fileId: data.fileId,
        fields: 'parents',
        supportsAllDrives: true,
      });
      const parents = fileResponse.data.parents;
      if (parents && parents.length > 0) {
        lookupFolderId = parents[0];
      }
    } else if (data.folderId) {
      lookupFolderId = data.folderId;
    }

    if (!lookupFolderId) {
      logger.warn(
        'No fileId or folderId available, cannot determine owner for failure notification'
      );
      return [];
    }

    return folderRecipients(
      lookupFolderId,
      FOLDER_OWNER_ROLES,
      'No owner or organizer found for folder',
      'folderId'
    );
  },
  render: renderFailureEmail,
  sentLog: (data, recipientCount, email) => ({
    message: 'Sent failure notification',
    fields: {
      ownerCount: recipientCount,
      stageName: data.stageName,
      subject: email.subject,
    },
  }),
};

async function deliverNotification<T>(
  route: NotificationRoute<T>,
  data: T
): Promise<void> {
  const saKeyJson = process.env.NOTIFICATION_SA_KEY;
  if (!saKeyJson) {
    logger.warn(
      `NOTIFICATION_SA_KEY is not set, skipping ${route.kind} notification email`
    );
    return;
  }

  const fromEmail = process.env.NOTIFICATION_FROM_EMAIL || '';
  let saKey: ServiceAccountKey;
  try {
    saKey = JSON.parse(saKeyJson) as ServiceAccountKey;
  } catch (error) {
    throw new ConfigurationError(
      `NOTIFICATION_SA_KEY is not valid JSON: ${String(error)}`
    );
  }

  const recipients = await route.recipients(data);
  if (recipients.length === 0) {
    return;
  }

  const email = route.render(data);

  // A retry mails every recipient again, so it is worth one only when nobody
  // received the mail; a partial failure is logged and acknowledged.
  const failures: { recipient: string; error: unknown }[] = [];
  for (const toEmail of recipients) {
    try {
      await sendEmail(toEmail, email, fromEmail, saKey);
    } catch (error) {
      failures.push({ recipient: toEmail, error });
    }
  }

  if (failures.length > 0) {
    logger.warn(
      `Failed to send ${route.kind} notification to ${failures.length} of ${recipients.length} recipients`,
      {
        failedRecipients: failures.map(({ recipient, error }) => ({
          recipient,
          error: error instanceof Error ? error.message : String(error),
        })),
      }
    );
  }
  if (failures.length === recipients.length) {
    throw failures[0].error;
  }

  const { message, fields } = route.sentLog(
    data,
    recipients.length - failures.length,
    email
  );
  logger.info(message, fields);
}

/**
 * Bind a route to the message body. The operation attribute is what says
 * which message a body is, so this is the one place the parsed body takes
 * the route's type.
 */
function routeFor<T>(
  route: NotificationRoute<T>
): (body: Record<string, unknown>) => Promise<void> {
  return (body) => deliverNotification(route, body as T);
}

const routes: Record<string, (body: Record<string, unknown>) => Promise<void>> =
  {
    [Operation.SuccessNotification]: routeFor(successRoute),
    [Operation.CalendarNotification]: routeFor(calendarRoute),
    [Operation.ReorganizationNotification]: routeFor(reorganizationRoute),
    [Operation.FailureNotification]: routeFor(failureRoute),
  };

// PubSub message attributes are delivered at the top level of the CloudEvent;
// cloudEvent.data carries only the base64-encoded message body.
type NotificationEvent = CloudEvent<MessagePublishedData> & {
  attributes?: Record<string, string>;
};

const notificationDispatcherHandler = async (
  cloudEvent: NotificationEvent
): Promise<void> => {
  try {
    logger.info('Received PubSub event', { cloudEvent });

    const { data: messageData } =
      parsePubSubEvent<Record<string, unknown>>(cloudEvent);

    const operation = (cloudEvent.attributes ?? {})['operation'];

    logger.info('Processing notification operation', { operation });

    const deliver = Object.hasOwn(routes, operation)
      ? routes[operation]
      : undefined;
    if (deliver) {
      await deliver(messageData);
    } else {
      logger.warn('Unknown notification operation', { operation });
    }
  } catch (error) {
    await handleStageFailure(error, {
      context: 'notificationDispatcher',
      label: 'Notification dispatcher',
      acknowledge: { notification: false },
    });
  }
};

export const notificationDispatcher = withEventContext(
  notificationDispatcherHandler
);
