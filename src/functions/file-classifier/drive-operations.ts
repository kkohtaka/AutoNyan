import { google, drive_v3 } from 'googleapis';
import { DriveAuth } from 'autonyan-shared';

// Recent files best reflect a folder's current naming convention, so only the
// newest names are handed to the name-generation prompt.
const MAX_REFERENCE_FILE_NAMES = 20;

/**
 * List file names in a folder, most recently created first
 *
 * A file already sitting in its target folder would otherwise appear in its
 * own collision list and be renamed away from a name nothing else holds, so
 * the caller excludes the document it is classifying by id.
 *
 * @param auth Drive identity credentials
 * @param folderId Folder ID to list files from
 * @param excludeFileId File ID to omit from the result, if present
 * @returns File names capped at MAX_REFERENCE_FILE_NAMES
 */
export async function listFileNamesInFolder(
  auth: DriveAuth,
  folderId: string,
  excludeFileId?: string
): Promise<string[]> {
  const drive = google.drive({ version: 'v3', auth });

  const response = await drive.files.list({
    q: `'${folderId}' in parents and mimeType!='application/vnd.google-apps.folder' and trashed=false`,
    fields: 'files(id, name)',
    orderBy: 'createdTime desc',
    // One extra row, so dropping the excluded file still leaves a full set of
    // reference names.
    pageSize: MAX_REFERENCE_FILE_NAMES + 1,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  const files: drive_v3.Schema$File[] = response.data.files || [];

  return files
    .filter((file: drive_v3.Schema$File) => file.id !== excludeFileId)
    .slice(0, MAX_REFERENCE_FILE_NAMES)
    .map((file: drive_v3.Schema$File) => file.name!);
}

/**
 * Move (and optionally rename) a file in Google Drive with a single
 * files.update call
 *
 * The folders live on a shared drive, so the service account must hold the
 * fileOrganizer (Content Manager) role on them — writer is enough to edit
 * files (including renames) but not to re-parent them, and yields a
 * non-transient 403. That role is granted by the share-drive-folders setup
 * script; do not retry 403s here, they never resolve on their own.
 *
 * A file that already sits in the destination is only renamed, and left
 * alone entirely when there is no new name either: naming the same folder as
 * both the parent to add and the parent to remove is not a no-op Drive can be
 * relied on to accept.
 *
 * @param auth Drive identity credentials
 * @param fileId File ID to move
 * @param targetFolderId Destination folder ID
 * @param newName New file name; omit to keep the current name
 */
export async function moveFileInDrive(
  auth: DriveAuth,
  fileId: string,
  targetFolderId: string,
  newName?: string
): Promise<void> {
  const drive = google.drive({ version: 'v3', auth });

  const file = await drive.files.get({
    fileId: fileId,
    fields: 'parents',
    supportsAllDrives: true,
  });

  const previousParents = file.data.parents ?? [];
  const alreadyInTarget = previousParents.includes(targetFolderId);

  if (alreadyInTarget && !newName) {
    return;
  }

  await drive.files.update({
    fileId: fileId,
    ...(alreadyInTarget
      ? {}
      : {
          addParents: targetFolderId,
          removeParents: previousParents.join(',') || undefined,
        }),
    requestBody: newName ? { name: newName } : {},
    fields: 'id, parents',
    supportsAllDrives: true,
  });
}

/**
 * Folders a file currently sits in
 * @param auth Drive identity credentials
 * @param fileId File ID
 * @returns The file's parent folder IDs
 */
export async function getFileParents(
  auth: DriveAuth,
  fileId: string
): Promise<string[]> {
  const drive = google.drive({ version: 'v3', auth });
  const file = await drive.files.get({
    fileId,
    fields: 'parents',
    supportsAllDrives: true,
  });
  return file.data.parents ?? [];
}

/**
 * Whether a failed Drive call may succeed when tried again: rate limiting,
 * a server error, or no HTTP answer at all (a network failure). Any other
 * HTTP status, such as the 403 of a missing role, will not resolve itself.
 * @param error What the Drive client threw
 * @returns true for a failure worth retrying
 */
export function isTransientDriveError(error: unknown): boolean {
  const candidate = error as {
    status?: unknown;
    code?: unknown;
    response?: { status?: unknown };
  } | null;
  const status = [
    candidate?.response?.status,
    candidate?.status,
    candidate?.code,
  ].find((value): value is number => typeof value === 'number');
  return status === undefined || status === 429 || status >= 500;
}
