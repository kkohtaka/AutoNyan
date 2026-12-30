import { Firestore } from '@google-cloud/firestore';
import { CloudEvent } from '@google-cloud/functions-framework';
import { PubSub } from '@google-cloud/pubsub';
import { MessagePublishedData } from '@google/events/cloud/pubsub/v1/MessagePublishedData';
import {
  categoryFolderSetHash,
  createDriveAuth,
  DriveAuth,
  ExtractedTextDocument,
  folderOrganizationFingerprint,
  formatCategoryPath,
  getProjectId,
  handleStageFailure,
  listCategoryTree,
  logger,
  namingRuleHash,
  parsePubSubEvent,
  resolveNamingRule,
  validateRequiredFields,
  withEventContext,
  EXTRACTED_TEXTS_COLLECTION,
  getFirestoreDatabaseId,
  requireEnvs,
  CalendarRegistrationRequest,
  ClassificationRequest,
  Operation,
  pageCoverage,
  SuccessNotification,
} from 'autonyan-shared';
import { google } from 'googleapis';
import { classifyWithGemini, ClassificationResult } from './classification';
import {
  getFileParents,
  isTransientDriveError,
  listFileNamesInFolder,
  moveFileInDrive,
} from './drive-operations';
import {
  readStoredDocument,
  updateDocumentWithClassification,
} from './firestore-operations';
import { PageInfo } from './partial-input';
import { generateFileName, resolveRenamedFileName } from './rename';
import { reorganizeDocument } from './reorganization';

interface Result {
  message: string;
  category: string | null;
  confidence: number;
  fileId: string;
  fileName: string;
  fileMoved?: boolean;
  skipped?: boolean;
}

// Where a classified document goes, and what its success notification says.
interface FilingDecision {
  targetFolderId: string;
  targetFolderName: string;
  renamedFileName: string | null;
  // A re-classification that again matched no category: the file stays put.
  stillUncategorized: boolean;
  category: string | null;
  categoryPath: string[] | null;
  confidence: number;
  reasoning: string;
  summary: string;
}

/**
 * Cloud Function triggered by PubSub message after Firestore document creation
 * Classifies documents using AI and moves them to appropriate folders in Google Drive
 */
const fileClassifierHandler = async (
  cloudEvent: CloudEvent<MessagePublishedData>
): Promise<Result> => {
  // Kept outside the try block so a permanent failure can still tell the
  // dispatcher which file it concerns; without an id it cannot resolve a
  // recipient and drops the notification.
  let fileId = '';
  let fileName = '';

  try {
    logger.info('Received PubSub event', { cloudEvent });

    // Parse PubSub event data
    const { data: eventData } =
      parsePubSubEvent<ClassificationRequest>(cloudEvent);

    // Validate required fields
    validateRequiredFields(eventData, [
      'firestoreDocId',
      'fileId',
      'fileName',
      'extractedText',
    ]);

    fileId = eventData.fileId;
    fileName = eventData.fileName;

    // Get environment variables
    const projectId = getProjectId();
    const {
      CATEGORY_ROOT_FOLDER_ID: categoryRootFolderId,
      UNCATEGORIZED_FOLDER_ID: uncategorizedFolderId,
    } = requireEnvs('CATEGORY_ROOT_FOLDER_ID', 'UNCATEGORIZED_FOLDER_ID');

    logger.info('Processing classification for file', {
      fileName: eventData.fileName,
      fileId: eventData.fileId,
    });

    const auth = await createDriveAuth([
      'https://www.googleapis.com/auth/drive',
    ]);

    logger.info('Fetching category folders', { categoryRootFolderId });
    const categoryFolders = await listCategoryTree(
      google.drive({ version: 'v3', auth }),
      categoryRootFolderId
    );

    if (categoryFolders.length === 0) {
      logger.warn('No category folders found in root folder', {
        categoryRootFolderId,
      });
    } else {
      logger.info('Found category folders', {
        count: categoryFolders.length,
        folderPaths: categoryFolders.map((f) => formatCategoryPath(f.path)),
      });
    }

    const folderSetHash = categoryFolderSetHash(
      categoryFolders.map((folder) => folder.id)
    );

    const pageInfo: PageInfo | undefined = pageCoverage(eventData);

    if (eventData.reorganization === true) {
      validateRequiredFields(eventData, [
        'reorganizationBatchId',
        'currentFolderId',
        'currentFileName',
      ]);

      // No success notification and no calendar registration: the reporter
      // sends one summary per folder, and the document's events were
      // registered when it was first filed.
      const outcome = await reorganizeDocument(
        {
          projectId,
          auth,
          firestore: new Firestore({
            databaseId: getFirestoreDatabaseId(),
          }),
          categoryFolders,
          pageInfo,
        },
        {
          firestoreDocId: eventData.firestoreDocId,
          fileId: eventData.fileId,
          fileName: eventData.fileName,
          extractedText: eventData.extractedText,
          reorganizationBatchId: eventData.reorganizationBatchId!,
          currentFolderId: eventData.currentFolderId!,
          currentFileName: eventData.currentFileName!,
          namingRuleHash: eventData.namingRuleHash,
        }
      );

      const result = {
        message: `Re-organization ${outcome.status}: ${eventData.fileName}`,
        category: null,
        confidence: 0,
        fileId: eventData.fileId,
        fileName: eventData.fileName,
      };

      logger.info('Re-organization completed', { result, outcome });

      return result;
    }

    const firestore = new Firestore({
      databaseId: getFirestoreDatabaseId(),
    });
    const documentPath = `${EXTRACTED_TEXTS_COLLECTION}/${eventData.firestoreDocId}`;

    // A redelivery of a request this stage already classified against the
    // same category folders would classify (billable) and notify again. The
    // sweeper republishes only after the folders changed, so it never matches.
    const stored = await readStoredDocument(firestore, documentPath);
    if (
      stored?.classifiedAt &&
      stored.categoryFolderSetHash === folderSetHash &&
      stored.categoryFolderId
    ) {
      return await finishStoredClassification(auth, eventData, stored);
    }

    logger.info('Classifying document with Gemini AI', { pageInfo });
    const classification = await classifyWithGemini(
      projectId,
      eventData.extractedText,
      categoryFolders,
      pageInfo
    );

    logger.info('Classification result', { classification });

    // Determine target folder (category folder or uncategorized)
    const targetFolderId =
      classification.categoryFolderId || uncategorizedFolderId;
    const targetFolderName = classification.categoryPath
      ? formatCategoryPath(classification.categoryPath)
      : 'Uncategorized';

    // Generate a content-derived file name, only when a category folder
    // matched (files routed to Uncategorized keep their original name).
    // Failures here are non-fatal: the file simply keeps its original name.
    let renamedFileName: string | null = null;
    let renameConfidence: number | null = null;
    let renameReasoning: string | null = null;

    if (classification.categoryFolderId) {
      try {
        const existingFileNames = await listFileNamesInFolder(
          auth,
          classification.categoryFolderId,
          eventData.fileId
        );

        logger.info('Generating file name with Gemini AI', {
          referenceFileCount: existingFileNames.length,
        });

        const generated = await generateFileName(
          projectId,
          eventData.extractedText,
          eventData.fileName,
          existingFileNames,
          {
            pageInfo,
            namingRule: resolveNamingRule(
              categoryFolders,
              classification.categoryFolderId
            ),
          }
        );

        renameConfidence = generated.confidence;
        renameReasoning = generated.reasoning;
        renamedFileName = resolveRenamedFileName(
          generated,
          eventData.fileName,
          existingFileNames
        );

        logger.info('File name generation result', {
          generated,
          renamedFileName,
        });
      } catch (renameError) {
        logger.warn('Failed to generate file name (keeping original name)', {
          error: renameError,
        });
      }
    }

    // Store the classification before moving the file, so a failed Drive move
    // does not lose it: its redelivery finishes the move from what is stored.
    logger.info('Updating Firestore document', { documentPath });

    await updateDocumentWithClassification(firestore, documentPath, {
      category: classification.categoryName,
      categoryPath: classification.categoryPath,
      categoryFolderId: targetFolderId,
      categoryFolderSetHash: folderSetHash,
      organizationFingerprint: classification.categoryFolderId
        ? folderOrganizationFingerprint(
            categoryFolders,
            classification.categoryFolderId
          )
        : null,
      namingRuleHash: classification.categoryFolderId
        ? namingRuleHash(
            resolveNamingRule(categoryFolders, classification.categoryFolderId)
          )
        : null,
      classificationConfidence: classification.confidence,
      classificationReasoning: classification.reasoning,
      classifiedAt: new Date().toISOString(),
      summary: classification.summary,
      originalFileName: eventData.fileName,
      renamedFileName,
      renameConfidence,
      renameReasoning,
    });

    // Published before the Drive move so calendar registration does not depend
    // on the move succeeding. The registrar owns the category-to-calendar
    // mapping and discards unmapped categories before any billable call.
    await publishCalendarRegistration(
      eventData,
      classification,
      targetFolderId
    );

    // A re-classification that again matches no category has nothing to do:
    // the file already sits in Uncategorized and the user was told so when it
    // was first filed. Moving it onto itself and mailing a second identical
    // report would both be noise.
    const stillUncategorized =
      eventData.reclassification === true && !classification.categoryFolderId;

    const fileMoved = await fileAndNotify(auth, eventData, {
      targetFolderId,
      targetFolderName,
      renamedFileName,
      stillUncategorized,
      category: classification.categoryName,
      categoryPath: classification.categoryPath,
      confidence: classification.confidence,
      reasoning: classification.reasoning,
      summary: classification.summary,
    });

    const result = {
      message: stillUncategorized
        ? `Re-classification found no category, file left in place: ${eventData.fileName}`
        : fileMoved
          ? `Successfully classified and moved file: ${eventData.fileName}`
          : `Successfully classified file (file move failed): ${eventData.fileName}`,
      category: classification.categoryName,
      confidence: classification.confidence,
      fileId: eventData.fileId,
      fileName: eventData.fileName,
      fileMoved,
    };

    logger.info('Classification completed', { result });

    return result;
  } catch (error) {
    const message = await handleStageFailure(error, {
      context: 'fileClassifier',
      label: 'File classification',
      acknowledge: {
        pubsub: () => new PubSub(),
        notification: {
          stageName: 'file-classifier',
          fileId,
          fileName,
        },
      },
    });

    return {
      message,
      category: null,
      confidence: 0,
      fileId: '',
      fileName: '',
      skipped: true,
    };
  }
};

export const fileClassifier = withEventContext(fileClassifierHandler);

async function publishCalendarRegistration(
  eventData: ClassificationRequest,
  classification: ClassificationResult,
  categoryFolderId: string
): Promise<void> {
  const calendarTopicName = process.env.CALENDAR_REGISTRAR_TOPIC;
  if (!calendarTopicName) {
    return;
  }

  try {
    const pubsub = new PubSub();
    const request: CalendarRegistrationRequest = {
      firestoreDocId: eventData.firestoreDocId,
      fileId: eventData.fileId,
      fileName: eventData.fileName,
      extractedText: eventData.extractedText,
      category: classification.categoryName,
      categoryFolderId,
      classificationConfidence: classification.confidence,
      modifiedTime: eventData.modifiedTime,
      objectName: eventData.objectName,
    };
    await pubsub.topic(calendarTopicName).publishMessage({
      json: request,
      attributes: {
        operation: Operation.CalendarRegistration,
        fileId: eventData.fileId,
      },
    });
  } catch (publishError) {
    // Non-fatal: the classification is already saved to Firestore.
    logger.warn('Failed to publish calendar registration trigger', {
      error: publishError,
    });
  }
}

/**
 * Move (and rename) the file to where its classification put it, then
 * publish the success notification
 *
 * A transient Drive failure is rethrown so the event is retried; the
 * redelivery finds the stored classification and finishes the move through
 * finishStoredClassification. Any other move failure leaves the file where it
 * is and is reported under its original name.
 * @returns Whether the file was moved
 */
async function fileAndNotify(
  auth: DriveAuth,
  eventData: ClassificationRequest,
  decision: FilingDecision
): Promise<boolean> {
  let fileMoved = false;
  if (decision.stillUncategorized) {
    logger.info('Re-classification found no category, leaving file in place', {
      fileId: eventData.fileId,
    });
  } else {
    try {
      logger.info('Moving file to folder', {
        targetFolderName: decision.targetFolderName,
        targetFolderId: decision.targetFolderId,
        renamedFileName: decision.renamedFileName,
      });
      await moveFileInDrive(
        auth,
        eventData.fileId,
        decision.targetFolderId,
        decision.renamedFileName ?? undefined
      );
      fileMoved = true;
      logger.info('File moved successfully');
    } catch (moveError) {
      if (isTransientDriveError(moveError)) {
        throw moveError;
      }
      // Classification is already saved to Firestore.
      logger.warn('Failed to move file in Drive (classification still saved)', {
        error: moveError,
      });
    }
  }

  // Published after the Drive move, so the email never reports a name the
  // file does not actually have: the rename only takes effect with the move.
  const notificationTopicName = process.env.NOTIFICATION_TOPIC;
  if (notificationTopicName && !decision.stillUncategorized) {
    try {
      const renamedFileName = fileMoved ? decision.renamedFileName : null;
      const pubsub = new PubSub();
      const notificationData: SuccessNotification = {
        firestoreDocId: eventData.firestoreDocId,
        fileId: eventData.fileId,
        fileName: renamedFileName ?? eventData.fileName,
        // Only set when the file was actually renamed; the dispatcher treats
        // its absence as "kept the original name".
        ...(renamedFileName !== null
          ? { originalFileName: eventData.fileName }
          : {}),
        category: decision.category,
        ...(decision.categoryPath
          ? { categoryPath: decision.categoryPath }
          : {}),
        confidence: decision.confidence,
        reasoning: decision.reasoning,
        summary: decision.summary,
        destinationFolderId: decision.targetFolderId,
        ...(eventData.reclassification ? { reclassified: true } : {}),
      };
      await pubsub.topic(notificationTopicName).publishMessage({
        json: notificationData,
        attributes: {
          operation: Operation.SuccessNotification,
          fileId: eventData.fileId,
        },
      });
    } catch (notifyError) {
      logger.warn('Failed to publish success notification', {
        error: notifyError,
      });
    }
  }

  return fileMoved;
}

/**
 * Handle a redelivery of a document already classified against the current
 * category folders, without classifying it again
 *
 * A file already in its stored folder means the delivery was handled: it is
 * skipped with no notification. Otherwise the earlier attempt stopped at the
 * Drive move, and the move is finished from the stored classification. The
 * calendar request was published before that move and is not sent again.
 */
async function finishStoredClassification(
  auth: DriveAuth,
  eventData: ClassificationRequest,
  stored: ExtractedTextDocument
): Promise<Result> {
  const targetFolderId = stored.categoryFolderId!;
  const category = stored.category ?? null;
  const confidence = stored.classificationConfidence ?? 0;

  const parents = await getFileParents(auth, eventData.fileId);
  if (parents.includes(targetFolderId)) {
    logger.info('Document already classified and filed, skipping redelivery', {
      fileId: eventData.fileId,
      targetFolderId,
    });
    return {
      message: `Skipped (already classified): ${eventData.fileName}`,
      category,
      confidence,
      fileId: eventData.fileId,
      fileName: eventData.fileName,
      skipped: true,
    };
  }

  logger.info('Document already classified but not filed, finishing the move', {
    fileId: eventData.fileId,
    targetFolderId,
  });
  const categoryPath = stored.categoryPath ?? null;
  const fileMoved = await fileAndNotify(auth, eventData, {
    targetFolderId,
    targetFolderName: categoryPath
      ? formatCategoryPath(categoryPath)
      : 'Uncategorized',
    renamedFileName: stored.renamedFileName ?? null,
    stillUncategorized: eventData.reclassification === true && !category,
    category,
    categoryPath,
    confidence,
    reasoning: stored.classificationReasoning ?? '',
    summary: stored.summary ?? '',
  });

  const result = {
    message: fileMoved
      ? `Successfully moved already classified file: ${eventData.fileName}`
      : `Already classified file not moved: ${eventData.fileName}`,
    category,
    confidence,
    fileId: eventData.fileId,
    fileName: eventData.fileName,
    fileMoved,
  };
  logger.info('Classification completed', { result });
  return result;
}
