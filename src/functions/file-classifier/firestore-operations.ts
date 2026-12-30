import { FieldValue, Firestore } from '@google-cloud/firestore';
import {
  ClassificationUpdate,
  ExtractedTextDocument,
  ReorganizationStatus,
} from 'autonyan-shared';

/**
 * Read the stored document, as a redelivery finds it
 * @param firestore Firestore instance
 * @param documentPath Full path to the document
 * @returns The stored fields, or undefined when the document does not exist
 */
export async function readStoredDocument(
  firestore: Firestore,
  documentPath: string
): Promise<ExtractedTextDocument | undefined> {
  const snapshot = await firestore.doc(documentPath).get();
  return snapshot.data() as ExtractedTextDocument | undefined;
}

/**
 * Update Firestore document with classification results
 * @param firestore Firestore instance
 * @param documentPath Full path to the document (e.g., "extracted_texts/doc123")
 * @param classification Classification data to store
 */
export async function updateDocumentWithClassification(
  firestore: Firestore,
  documentPath: string,
  classification: ClassificationUpdate
): Promise<void> {
  const docRef = firestore.doc(documentPath);

  await docRef.update({
    category: classification.category,
    categoryPath: classification.categoryPath,
    categoryFolderId: classification.categoryFolderId,
    categoryFolderSetHash: classification.categoryFolderSetHash,
    organizationFingerprint: classification.organizationFingerprint,
    namingRuleHash: classification.namingRuleHash,
    classificationConfidence: classification.classificationConfidence,
    classificationReasoning: classification.classificationReasoning,
    classifiedAt: classification.classifiedAt,
    summary: classification.summary,
    originalFileName: classification.originalFileName,
    renamedFileName: classification.renamedFileName,
    renameConfidence: classification.renameConfidence,
    renameReasoning: classification.renameReasoning,
  });
}

export interface OrganizationHistoryEntry {
  fileName: string;
  folderId: string;
  // Identifies the sweep that asked for the change. It also makes the entry
  // identical across redeliveries of one request, so arrayUnion stores it once.
  reorganizationBatchId: string;
}

/**
 * Append the name and folder a file is about to lose to its history
 *
 * Written before the file is touched, so the record to restore from exists
 * even when the change that follows is only half applied.
 *
 * @param firestore Firestore instance
 * @param documentPath Full path to the document
 * @param entry Name and folder the file has before the change
 */
export async function recordOrganizationHistory(
  firestore: Firestore,
  documentPath: string,
  entry: OrganizationHistoryEntry
): Promise<void> {
  await firestore.doc(documentPath).update({
    organizationHistory: FieldValue.arrayUnion(entry),
  });
}

export interface ReorganizationOutcome {
  status: Exclude<ReorganizationStatus, 'pending'>;
  previousFileName: string;
  // Set when the file was renamed.
  newFileName?: string;
  // Set when the file was moved into a subfolder.
  newFolder?: {
    id: string;
    path: string[];
    organizationFingerprint: string;
  };
  // Set when the destination's current rule becomes the one the name is
  // held to: a name was generated under it, whether or not it replaced the
  // old one, or a name with no recorded rule moved under it.
  namingRuleHash?: string;
  error?: string;
}

/**
 * Record how a re-organization request ended, and bring the document's own
 * name and folder fields in line with what was applied in Drive
 *
 * The outcome is written field by field under `reorganization` because the
 * sweeper owns the rest of that record (the batch and the folder the request
 * came from), which the reporter groups by.
 *
 * @param firestore Firestore instance
 * @param documentPath Full path to the document
 * @param outcome What the re-organization did
 */
export async function recordReorganizationOutcome(
  firestore: Firestore,
  documentPath: string,
  outcome: ReorganizationOutcome
): Promise<void> {
  await firestore.doc(documentPath).update({
    'reorganization.status': outcome.status,
    'reorganization.completedAt': new Date().toISOString(),
    'reorganization.previousFileName': outcome.previousFileName,
    ...(outcome.newFileName
      ? {
          'reorganization.newFileName': outcome.newFileName,
          renamedFileName: outcome.newFileName,
        }
      : {}),
    ...(outcome.newFolder
      ? {
          'reorganization.newFolderId': outcome.newFolder.id,
          'reorganization.newFolderPath': outcome.newFolder.path,
          categoryFolderId: outcome.newFolder.id,
          categoryPath: outcome.newFolder.path,
          organizationFingerprint: outcome.newFolder.organizationFingerprint,
        }
      : {}),
    ...(outcome.namingRuleHash
      ? { namingRuleHash: outcome.namingRuleHash }
      : {}),
    ...(outcome.error ? { 'reorganization.error': outcome.error } : {}),
  });
}
