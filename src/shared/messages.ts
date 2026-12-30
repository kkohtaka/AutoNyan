// The messages the stages publish to each other. Rules for changing them: the
// Pipeline Message Pattern in CLAUDE.md.

/** The `operation` attribute each message is published with */
export const Operation = {
  FileClassification: 'file-classification',
  FileReorganization: 'file-reorganization',
  CalendarRegistration: 'calendar-registration',
  SuccessNotification: 'success-notification',
  FailureNotification: 'failure-notification',
  CalendarNotification: 'calendar-notification',
  ReorganizationNotification: 'reorganization-notification',
} as const;

export type OperationName = (typeof Operation)[keyof typeof Operation];

/**
 * Request to classify a stored document, published by the writer and by the
 * re-classification sweep, consumed by the classifier
 */
export interface ClassificationRequest {
  firestoreDocId: string;
  fileId: string;
  fileName: string;
  extractedText: string;
  confidence: number;
  // Reference date for resolving year-less dates during calendar extraction.
  modifiedTime?: string;
  // Source file for calendar extraction, which needs the document's layout.
  objectName?: string;
  // Page coverage of extractedText: the writer stores only the opening pages
  // of a long document, and the prompts say so when the two differ. Both or
  // neither are present (buildClassificationRequest).
  totalPages?: number;
  includedPages?: number;
  // Set by the re-classification sweep, so the notification can tell the
  // recipient this document was filed once before under Uncategorized.
  reclassification?: boolean;
  // Set by the sweep for a document that is already filed, when its folder's
  // naming rule or subfolders have changed. The remaining fields accompany
  // it: where the sweep found the file, under which name, in which batch, and
  // the hash of the rule its current name was generated under.
  reorganization?: boolean;
  reorganizationBatchId?: string;
  currentFolderId?: string;
  currentFileName?: string;
  namingRuleHash?: string;
}

/** Page coverage of a classification request's text */
export interface PageCoverage {
  totalPages: number;
  includedPages: number;
}

/**
 * Build a classification request, keeping the page counts only as a pair
 *
 * The counts come from a stored document, where a document written before
 * they existed has neither; a request carries both or none.
 * @param fields The request, with the page counts as read
 * @returns The request to publish
 */
export function buildClassificationRequest({
  totalPages,
  includedPages,
  ...fields
}: Omit<ClassificationRequest, 'totalPages' | 'includedPages'> & {
  totalPages?: unknown;
  includedPages?: unknown;
}): ClassificationRequest {
  return {
    ...fields,
    ...(typeof totalPages === 'number' && typeof includedPages === 'number'
      ? { totalPages, includedPages }
      : {}),
  };
}

/**
 * Page coverage of a received classification request
 * @param request The request
 * @returns Both counts, or undefined when the request does not carry them
 */
export function pageCoverage(
  request: Pick<ClassificationRequest, 'totalPages' | 'includedPages'>
): PageCoverage | undefined {
  return typeof request.totalPages === 'number' &&
    typeof request.includedPages === 'number'
    ? { totalPages: request.totalPages, includedPages: request.includedPages }
    : undefined;
}

/**
 * Request to register a classified document's events, published by the
 * classifier, consumed by the calendar registrar
 */
export interface CalendarRegistrationRequest {
  firestoreDocId: string;
  fileId: string;
  fileName: string;
  extractedText: string;
  // Null when the classifier matched no category; such a document is filed as
  // Uncategorized and never maps to a calendar.
  category?: string | null;
  // The folder the classifier filed the document into; it sets one on every
  // request.
  categoryFolderId: string;
  classificationConfidence?: number;
  modifiedTime?: string;
  // The source file in the document-storage bucket, which keeps the layout
  // the OCR text loses.
  objectName?: string;
}

/** A classified and filed document, published by the classifier */
export interface SuccessNotification {
  firestoreDocId: string;
  fileId: string;
  // Name the file actually has after processing.
  fileName: string;
  // Set only when the file was renamed; its absence means the file kept its
  // original name.
  originalFileName?: string;
  // Top-level category name; the subject line shows it.
  category: string | null;
  // Folder names from the top-level category down to the destination, when
  // the document was filed into a category.
  categoryPath?: string[];
  confidence: number;
  reasoning: string;
  summary: string;
  destinationFolderId: string;
  // Set when the document had already been filed under Uncategorized and was
  // re-classified after a matching category folder appeared. Such a document
  // is renamed for the first time at this point, so the mail has to account
  // for a name the recipient has never seen.
  reclassified?: boolean;
}

/** A stage's permanent failure, published through publishFailureNotification */
export interface FailureNotification {
  fileId?: string;
  folderId?: string;
  fileName?: string;
  stageName: string;
  errorMessage: string;
  // Absent on a message published by a stage that predates the field.
  eventId?: string;
}

export interface CalendarEventSummary {
  // Absent on a payload from before menus were classified, which means event.
  kind?: 'event' | 'lunch_menu';
  title: string;
  // Resolved calendar date, as YYYY-MM-DD.
  date: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  confidence: number;
}

/** Events registered for a document, published by the calendar registrar */
export interface CalendarNotification {
  firestoreDocId: string;
  fileId: string;
  fileName: string;
  // Category folder the document was filed into; its collaborators are the
  // recipients. The calendar's own ACL cannot be read, since acl.list requires
  // calendar-owner rights that the sharing model does not grant.
  categoryFolderId: string;
  calendarId: string;
  category: string;
  registeredEvents: CalendarEventSummary[];
  // Events extracted below the confidence threshold. Reported rather than
  // silently discarded, so a missed event is visible to the recipient.
  droppedEvents: CalendarEventSummary[];
  // The source text was longer than the extraction limit, so events may be
  // missing entirely.
  truncated: boolean;
}

export interface ReorganizedFileSummary {
  fileId: string;
  previousFileName: string;
  // Name the file has after the re-organization; equal to the previous name
  // when it was only moved.
  fileName: string;
  // Folder names down to the subfolder the file was moved into. Absent when
  // the file stayed in its folder.
  movedToPath?: string[];
}

/** One folder's re-organization batch, published by the reporter */
export interface ReorganizationNotification {
  // The folder whose naming rule or subfolders changed.
  folderId: string;
  folderPath: string[];
  items: ReorganizedFileSummary[];
  // Files of the same batch whose change could not be applied in Drive.
  failedCount: number;
}
