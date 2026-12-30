import { ReorganizationRecord } from './folder-organization';

// One document per processed file in EXTRACTED_TEXTS_COLLECTION. The writer
// creates it, the classifier and the sweeper update it, and the sweeper and
// the reporter read it back.

export interface PageConfidence {
  pageNumber: number;
  confidence: number;
}

/** The fields the writer creates the document with */
export interface ExtractedTextFields {
  fileId: string;
  objectName: string;
  extractedText: string;
  confidence: number;
  pages: PageConfidence[];
  // Pages with text in the Vision result, and how many of them extractedText
  // holds; the classifier tells the model when the two differ.
  totalPages: number;
  includedPages: number;
  extractedAt: string;
  mimeType: string;
  fileName: string;
  fileSize: number;
  contentHash: string;
  visionResultPath: string;
  // Drive's modifiedTime at ingestion, the reference date for calendar
  // registration when the document is re-processed later.
  modifiedTime?: string;
}

/** The fields the classifier writes once it has classified the document */
export interface ClassificationUpdate {
  // Top-level category name. It stays the top-level name for a document
  // filed into a subfolder, because calendars are mapped by it.
  category: string | null;
  // Folder names from the top-level category down to the destination.
  categoryPath: string[] | null;
  categoryFolderId: string | null;
  // Fingerprint of the category folders that existed for this run. The
  // re-classification sweep compares it against the current set to decide
  // whether an uncategorized document is worth another attempt.
  categoryFolderSetHash: string;
  // Fingerprint of the destination folder's naming rule and subfolders, and
  // of the naming rule alone. The sweep re-organizes the document once the
  // folder's fingerprint has moved on; the rule's own hash tells a changed
  // rule from a new subfolder, which calls for a move but not a rename. Both
  // are null for a document filed under Uncategorized.
  organizationFingerprint: string | null;
  namingRuleHash: string | null;
  classificationConfidence: number;
  classificationReasoning: string;
  classifiedAt: string;
  summary: string;
  originalFileName: string;
  renamedFileName: string | null;
  renameConfidence: number | null;
  renameReasoning: string | null;
}

/**
 * The stored document as a reader sees it
 *
 * Every field is optional to a reader: a document stored before a field
 * existed lacks it, so reads keep their defaults.
 */
export type ExtractedTextDocument = Partial<
  ExtractedTextFields & ClassificationUpdate
> & {
  reorganization?: ReorganizationRecord;
};
