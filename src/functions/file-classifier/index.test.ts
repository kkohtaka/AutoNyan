import { fileClassifier } from './index';
import { CloudEvent } from '@google-cloud/functions-framework';
import { MessagePublishedData } from '@google/events/cloud/pubsub/v1/MessagePublishedData';
import { PubSub } from '@google-cloud/pubsub';
import {
  categoryFolderSetHash,
  folderOrganizationFingerprint,
  namingRuleHash,
  PermanentError,
} from 'autonyan-shared';

// Mock dependencies
jest.mock('@google-cloud/firestore', () => ({
  Firestore: jest.fn(() => ({})),
}));

jest.mock('@google-cloud/pubsub');
const mockPubSub = PubSub as jest.MockedClass<typeof PubSub>;

jest.mock('autonyan-shared', () => ({
  ...jest.requireActual('autonyan-shared'),
  createDriveAuth: jest.fn().mockResolvedValue({ mockDriveAuth: true }),
  listCategoryTree: jest.fn(),
}));

jest.mock('googleapis', () => ({
  google: { drive: jest.fn(() => ({ mockDriveClient: true })) },
}));

jest.mock('./drive-operations');
jest.mock('./classification');
jest.mock('./firestore-operations');
jest.mock('./rename');
jest.mock('./reorganization');

const {
  createDriveAuth: mockCreateDriveAuth,
  listCategoryTree: mockListCategoryTree,
  // eslint-disable-next-line @typescript-eslint/no-require-imports, no-undef
} = require('autonyan-shared');

const topLevel = (id: string, name: string, description?: string) => ({
  id,
  name,
  path: [name],
  parentId: 'root-folder-id',
  ...(description ? { description } : {}),
});

const subfolder = (
  id: string,
  parent: { id: string; path: string[] },
  name: string,
  description?: string
) => ({
  id,
  name,
  path: [...parent.path, name],
  parentId: parent.id,
  ...(description ? { description } : {}),
});

const mockListFileNamesInFolder = jest.fn();
const mockMoveFileInDrive = jest.fn();
const mockClassifyWithGemini = jest.fn();
const mockUpdateDocumentWithClassification = jest.fn();
const mockGenerateFileName = jest.fn();
const mockResolveRenamedFileName = jest.fn();
const mockReorganizeDocument = jest.fn();
const mockGetFileParents = jest.fn();
const mockReadStoredDocument = jest.fn();

// A Drive error with the HTTP status the client reports it with.
const driveError = (message: string, status: number) =>
  Object.assign(new Error(message), { code: status });

describe('fileClassifier', () => {
  let mockPublishMessage: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();

    // Mock PubSub used for success/failure notifications
    mockPublishMessage = jest.fn().mockResolvedValue('message-id');
    mockPubSub.mockImplementation(
      () =>
        ({
          topic: jest.fn().mockReturnValue({
            publishMessage: mockPublishMessage,
          }),
        }) as any
    );

    // Set up mock implementations for imported functions
    // eslint-disable-next-line @typescript-eslint/no-require-imports, no-undef
    const driveOps = require('./drive-operations');
    driveOps.listFileNamesInFolder = mockListFileNamesInFolder;
    driveOps.moveFileInDrive = mockMoveFileInDrive;
    driveOps.getFileParents = mockGetFileParents;
    driveOps.isTransientDriveError =
      jest.requireActual('./drive-operations').isTransientDriveError;

    // eslint-disable-next-line @typescript-eslint/no-require-imports, no-undef
    const classification = require('./classification');
    classification.classifyWithGemini = mockClassifyWithGemini;

    // eslint-disable-next-line @typescript-eslint/no-require-imports, no-undef
    const firestoreOps = require('./firestore-operations');
    firestoreOps.updateDocumentWithClassification =
      mockUpdateDocumentWithClassification;
    firestoreOps.readStoredDocument = mockReadStoredDocument;
    // A first delivery: nothing classified yet.
    mockReadStoredDocument.mockResolvedValue(undefined);

    // eslint-disable-next-line @typescript-eslint/no-require-imports, no-undef
    const rename = require('./rename');
    rename.generateFileName = mockGenerateFileName;
    rename.resolveRenamedFileName = mockResolveRenamedFileName;

    // eslint-disable-next-line @typescript-eslint/no-require-imports, no-undef
    const reorganization = require('./reorganization');
    reorganization.reorganizeDocument = mockReorganizeDocument;

    // Defaults: name generation succeeds but the guards keep the original name
    mockListFileNamesInFolder.mockResolvedValue([]);
    mockGenerateFileName.mockResolvedValue({
      fileName: '生成された名前',
      confidence: 0.9,
      reasoning: '内容から命名',
    });
    mockResolveRenamedFileName.mockReturnValue(null);

    // Set up environment variables
    process.env.PROJECT_ID = 'test-project';
    process.env.CATEGORY_ROOT_FOLDER_ID = 'root-folder-id';
    process.env.UNCATEGORIZED_FOLDER_ID = 'uncategorized-folder-id';
  });

  afterEach(() => {
    delete process.env.PROJECT_ID;
    delete process.env.CATEGORY_ROOT_FOLDER_ID;
    delete process.env.UNCATEGORIZED_FOLDER_ID;
    delete process.env.NOTIFICATION_TOPIC;
    delete process.env.CALENDAR_REGISTRAR_TOPIC;
  });

  const createPubSubEvent = (data: {
    firestoreDocId: string;
    fileId: string;
    fileName: string;
    extractedText: string;
    confidence: number;
    modifiedTime?: string;
    objectName?: string;
    totalPages?: number;
    includedPages?: number;
    reclassification?: boolean;
    reorganization?: boolean;
    reorganizationBatchId?: string;
    currentFolderId?: string;
    currentFileName?: string;
    namingRuleHash?: string;
  }): CloudEvent<MessagePublishedData> => ({
    specversion: '1.0',
    id: 'test-event-id',
    source: 'test-source',
    type: 'google.cloud.pubsub.topic.v1.messagePublished',
    time: new Date().toISOString(),
    data: {
      data: Buffer.from(JSON.stringify(data)).toString('base64'),
      message_id: 'test-message-id',
      publish_time: new Date().toISOString(),
    } as unknown as MessagePublishedData,
  });

  it('should classify document and move to category folder with a renamed file name', async () => {
    const event = createPubSubEvent({
      firestoreDocId: 'doc123',
      fileId: 'file-123',
      fileName: 'invoice.pdf',
      extractedText: '請求書 金額: 10000円 支払期限: 2024-01-31',
      confidence: 1,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
      topLevel('folder-contracts', '契約書'),
    ]);

    mockClassifyWithGemini.mockResolvedValue({
      categoryName: '請求書',
      categoryPath: ['請求書'],
      categoryFolderId: 'folder-invoices',
      confidence: 0.95,
      reasoning: 'Document contains invoice-related keywords',
      summary: '請求書に関する文書です。',
    });

    mockListFileNamesInFolder.mockResolvedValue([
      '2024-01-15_請求書_ネコ商会.pdf',
    ]);
    mockGenerateFileName.mockResolvedValue({
      fileName: '2024-01-31_請求書_サンプル商事',
      confidence: 0.9,
      reasoning: '既存の命名規則に合わせました',
    });
    mockResolveRenamedFileName.mockReturnValue(
      '2024-01-31_請求書_サンプル商事.pdf'
    );

    mockMoveFileInDrive.mockResolvedValue(undefined);
    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    const result = await fileClassifier(event);

    expect(result.message).toContain('Successfully classified and moved file');
    expect(result.category).toBe('請求書');
    expect(result.confidence).toBe(0.95);
    expect(result.fileId).toBe('file-123');
    expect(result.fileName).toBe('invoice.pdf');

    expect(mockCreateDriveAuth).toHaveBeenCalledWith([
      'https://www.googleapis.com/auth/drive',
    ]);
    expect(mockListCategoryTree).toHaveBeenCalledWith(
      { mockDriveClient: true },
      'root-folder-id'
    );
    expect(mockClassifyWithGemini).toHaveBeenCalledWith(
      'test-project',
      '請求書 金額: 10000円 支払期限: 2024-01-31',
      [
        topLevel('folder-invoices', '請求書'),
        topLevel('folder-contracts', '契約書'),
      ],
      undefined
    );
    // The processed file is excluded so it cannot collide with its own name
    // when it is already in the target folder.
    expect(mockListFileNamesInFolder).toHaveBeenCalledWith(
      expect.objectContaining({ mockDriveAuth: true }),
      'folder-invoices',
      'file-123'
    );
    expect(mockGenerateFileName).toHaveBeenCalledWith(
      'test-project',
      '請求書 金額: 10000円 支払期限: 2024-01-31',
      'invoice.pdf',
      ['2024-01-15_請求書_ネコ商会.pdf'],
      { pageInfo: undefined, namingRule: undefined }
    );
    expect(mockResolveRenamedFileName).toHaveBeenCalledWith(
      {
        fileName: '2024-01-31_請求書_サンプル商事',
        confidence: 0.9,
        reasoning: '既存の命名規則に合わせました',
      },
      'invoice.pdf',
      ['2024-01-15_請求書_ネコ商会.pdf']
    );
    expect(mockMoveFileInDrive).toHaveBeenCalledWith(
      expect.objectContaining({ mockDriveAuth: true }),
      'file-123',
      'folder-invoices',
      '2024-01-31_請求書_サンプル商事.pdf'
    );
    expect(mockUpdateDocumentWithClassification).toHaveBeenCalledWith(
      expect.any(Object),
      'extracted_texts/doc123',
      {
        category: '請求書',
        categoryPath: ['請求書'],
        categoryFolderId: 'folder-invoices',
        categoryFolderSetHash: expect.any(String),
        organizationFingerprint: expect.any(String),
        namingRuleHash: expect.any(String),
        classificationConfidence: 0.95,
        classificationReasoning: 'Document contains invoice-related keywords',
        classifiedAt: expect.any(String),
        summary: '請求書に関する文書です。',
        originalFileName: 'invoice.pdf',
        renamedFileName: '2024-01-31_請求書_サンプル商事.pdf',
        renameConfidence: 0.9,
        renameReasoning: '既存の命名規則に合わせました',
      }
    );
  });

  it('should keep the original name when the rename guards reject the proposal', async () => {
    const event = createPubSubEvent({
      firestoreDocId: 'doc123',
      fileId: 'file-123',
      fileName: 'invoice.pdf',
      extractedText: '請求書',
      confidence: 1,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
    ]);
    mockClassifyWithGemini.mockResolvedValue({
      categoryName: '請求書',
      categoryPath: ['請求書'],
      categoryFolderId: 'folder-invoices',
      confidence: 0.95,
      reasoning: 'invoice',
      summary: '請求書です。',
    });
    // Defaults: generateFileName succeeds, resolveRenamedFileName returns null

    mockMoveFileInDrive.mockResolvedValue(undefined);
    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    await fileClassifier(event);

    expect(mockMoveFileInDrive).toHaveBeenCalledWith(
      expect.objectContaining({ mockDriveAuth: true }),
      'file-123',
      'folder-invoices',
      undefined
    );
    expect(mockUpdateDocumentWithClassification).toHaveBeenCalledWith(
      expect.any(Object),
      'extracted_texts/doc123',
      expect.objectContaining({
        originalFileName: 'invoice.pdf',
        renamedFileName: null,
        renameConfidence: 0.9,
        renameReasoning: '内容から命名',
      })
    );
  });

  it('should keep the original name when name generation fails', async () => {
    const event = createPubSubEvent({
      firestoreDocId: 'doc123',
      fileId: 'file-123',
      fileName: 'invoice.pdf',
      extractedText: '請求書',
      confidence: 1,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
    ]);
    mockClassifyWithGemini.mockResolvedValue({
      categoryName: '請求書',
      categoryPath: ['請求書'],
      categoryFolderId: 'folder-invoices',
      confidence: 0.95,
      reasoning: 'invoice',
      summary: '請求書です。',
    });
    mockGenerateFileName.mockRejectedValue(new Error('Gemini unavailable'));

    mockMoveFileInDrive.mockResolvedValue(undefined);
    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    const result = await fileClassifier(event);

    expect(result.category).toBe('請求書');
    expect(mockMoveFileInDrive).toHaveBeenCalledWith(
      expect.objectContaining({ mockDriveAuth: true }),
      'file-123',
      'folder-invoices',
      undefined
    );
    expect(mockUpdateDocumentWithClassification).toHaveBeenCalledWith(
      expect.any(Object),
      'extracted_texts/doc123',
      expect.objectContaining({
        originalFileName: 'invoice.pdf',
        renamedFileName: null,
        renameConfidence: null,
        renameReasoning: null,
      })
    );
  });

  it('should not fail when the move and rename call fails', async () => {
    const event = createPubSubEvent({
      firestoreDocId: 'doc123',
      fileId: 'file-123',
      fileName: 'invoice.pdf',
      extractedText: '請求書',
      confidence: 1,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
    ]);
    mockClassifyWithGemini.mockResolvedValue({
      categoryName: '請求書',
      categoryPath: ['請求書'],
      categoryFolderId: 'folder-invoices',
      confidence: 0.95,
      reasoning: 'invoice',
      summary: '請求書です。',
    });
    mockResolveRenamedFileName.mockReturnValue('請求書_2024-01.pdf');
    mockMoveFileInDrive.mockRejectedValue(
      driveError('insufficient permissions', 403)
    );
    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    const result = await fileClassifier(event);

    expect(result.message).toContain('file move failed');
    expect(result.category).toBe('請求書');
    expect(mockUpdateDocumentWithClassification).toHaveBeenCalled();
  });

  it('should publish a success notification when NOTIFICATION_TOPIC is set', async () => {
    process.env.NOTIFICATION_TOPIC = 'notification-trigger';

    const event = createPubSubEvent({
      firestoreDocId: 'doc123',
      fileId: 'file-123',
      fileName: 'invoice.pdf',
      extractedText: '請求書 金額: 10000円',
      confidence: 1,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
    ]);
    mockClassifyWithGemini.mockResolvedValue({
      categoryName: '請求書',
      categoryPath: ['請求書'],
      categoryFolderId: 'folder-invoices',
      confidence: 0.95,
      reasoning: 'invoice',
      summary: '請求書です。',
    });
    mockMoveFileInDrive.mockResolvedValue(undefined);
    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    await fileClassifier(event);

    expect(mockPublishMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        attributes: expect.objectContaining({
          operation: 'success-notification',
          fileId: 'file-123',
        }),
        json: expect.objectContaining({
          fileName: 'invoice.pdf',
          category: '請求書',
          categoryPath: ['請求書'],
          destinationFolderId: 'folder-invoices',
        }),
      })
    );
    // Not renamed: the payload must not imply one
    expect(mockPublishMessage.mock.calls[0][0].json).not.toHaveProperty(
      'originalFileName'
    );
  });

  it('should notify with the renamed file name and the original name', async () => {
    process.env.NOTIFICATION_TOPIC = 'notification-trigger';

    const event = createPubSubEvent({
      firestoreDocId: 'doc123',
      fileId: 'file-123',
      fileName: 'invoice.pdf',
      extractedText: '請求書 金額: 10000円',
      confidence: 1,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
    ]);
    mockClassifyWithGemini.mockResolvedValue({
      categoryName: '請求書',
      categoryPath: ['請求書'],
      categoryFolderId: 'folder-invoices',
      confidence: 0.95,
      reasoning: 'invoice',
      summary: '請求書です。',
    });
    mockResolveRenamedFileName.mockReturnValue('2024-01-31_請求書.pdf');
    mockMoveFileInDrive.mockResolvedValue(undefined);
    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    await fileClassifier(event);

    expect(mockPublishMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        json: expect.objectContaining({
          fileName: '2024-01-31_請求書.pdf',
          originalFileName: 'invoice.pdf',
        }),
      })
    );
  });

  it('should notify with the original name when the rename never took effect', async () => {
    process.env.NOTIFICATION_TOPIC = 'notification-trigger';

    const event = createPubSubEvent({
      firestoreDocId: 'doc123',
      fileId: 'file-123',
      fileName: 'invoice.pdf',
      extractedText: '請求書',
      confidence: 1,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
    ]);
    mockClassifyWithGemini.mockResolvedValue({
      categoryName: '請求書',
      categoryPath: ['請求書'],
      categoryFolderId: 'folder-invoices',
      confidence: 0.95,
      reasoning: 'invoice',
      summary: '請求書です。',
    });
    mockResolveRenamedFileName.mockReturnValue('2024-01-31_請求書.pdf');
    mockMoveFileInDrive.mockRejectedValue(
      driveError('insufficient permissions', 403)
    );
    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    await fileClassifier(event);

    const payload = mockPublishMessage.mock.calls[0][0].json;
    expect(payload.fileName).toBe('invoice.pdf');
    expect(payload).not.toHaveProperty('originalFileName');
  });

  it('should not fail when success notification publishing throws', async () => {
    process.env.NOTIFICATION_TOPIC = 'notification-trigger';
    mockPublishMessage.mockRejectedValueOnce(new Error('publish failed'));

    const event = createPubSubEvent({
      firestoreDocId: 'doc123',
      fileId: 'file-123',
      fileName: 'invoice.pdf',
      extractedText: '請求書',
      confidence: 1,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
    ]);
    mockClassifyWithGemini.mockResolvedValue({
      categoryName: '請求書',
      categoryPath: ['請求書'],
      categoryFolderId: 'folder-invoices',
      confidence: 0.95,
      reasoning: 'invoice',
      summary: '請求書です。',
    });
    mockMoveFileInDrive.mockResolvedValue(undefined);
    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    const result = await fileClassifier(event);

    expect(result.category).toBe('請求書');
  });

  it('should publish a failure notification on permanent failure when NOTIFICATION_TOPIC is set', async () => {
    process.env.NOTIFICATION_TOPIC = 'notification-trigger';

    // Missing required fields -> permanent failure
    const event: CloudEvent<MessagePublishedData> = {
      specversion: '1.0',
      id: 'test-event-id',
      source: 'test-source',
      type: 'google.cloud.pubsub.topic.v1.messagePublished',
      time: new Date().toISOString(),
      data: {
        data: Buffer.from(JSON.stringify({})).toString('base64'),
        message_id: 'test-message-id',
        publish_time: new Date().toISOString(),
      } as unknown as MessagePublishedData,
    };

    const result = await fileClassifier(event, { eventId: 'event-123' });

    expect(result.skipped).toBe(true);
    expect(mockPublishMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        json: expect.objectContaining({ eventId: 'event-123' }),
        attributes: expect.objectContaining({
          operation: 'failure-notification',
        }),
      })
    );
  });

  it('should name the file in a failure notification raised after validation', async () => {
    process.env.NOTIFICATION_TOPIC = 'notification-trigger';
    mockListCategoryTree.mockResolvedValue([]);
    mockClassifyWithGemini.mockRejectedValue(
      new PermanentError('Gemini rejected the document')
    );

    const result = await fileClassifier(
      createPubSubEvent({
        firestoreDocId: 'doc-123',
        fileId: 'file-123',
        fileName: 'document.pdf',
        extractedText: 'Test',
        confidence: 0.9,
      })
    );

    expect(result.skipped).toBe(true);
    expect(mockPublishMessage).toHaveBeenCalledWith({
      json: expect.objectContaining({
        fileId: 'file-123',
        fileName: 'document.pdf',
        stageName: 'file-classifier',
      }),
      attributes: { operation: 'failure-notification', fileId: 'file-123' },
    });
  });

  it('should move to uncategorized folder if no category matched', async () => {
    const event = createPubSubEvent({
      firestoreDocId: 'doc456',
      fileId: 'file-456',
      fileName: 'unknown.pdf',
      extractedText: 'Some random text',
      confidence: 1,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
    ]);

    mockClassifyWithGemini.mockResolvedValue({
      categoryName: null,
      categoryPath: null,
      categoryFolderId: null,
      confidence: 0.3,
      reasoning: 'Cannot determine category',
      summary: '不明なカテゴリの文書です。',
    });

    mockMoveFileInDrive.mockResolvedValue(undefined);
    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    const result = await fileClassifier(event);

    expect(result.category).toBeNull();
    expect(mockListFileNamesInFolder).not.toHaveBeenCalled();
    expect(mockGenerateFileName).not.toHaveBeenCalled();
    expect(mockMoveFileInDrive).toHaveBeenCalledWith(
      expect.objectContaining({ mockDriveAuth: true }),
      'file-456',
      'uncategorized-folder-id',
      undefined
    );
    expect(mockUpdateDocumentWithClassification).toHaveBeenCalledWith(
      expect.any(Object),
      'extracted_texts/doc456',
      expect.objectContaining({
        category: null,
        categoryFolderId: 'uncategorized-folder-id',
        originalFileName: 'unknown.pdf',
        renamedFileName: null,
        renameConfidence: null,
        renameReasoning: null,
      })
    );
  });

  it('should record the category folder set the classification ran against', async () => {
    const event = createPubSubEvent({
      firestoreDocId: 'doc456',
      fileId: 'file-456',
      fileName: 'unknown.pdf',
      extractedText: 'Some random text',
      confidence: 1,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
    ]);

    mockClassifyWithGemini.mockResolvedValue({
      categoryName: null,
      categoryPath: null,
      categoryFolderId: null,
      confidence: 0.3,
      reasoning: 'Cannot determine category',
      summary: '不明なカテゴリの文書です。',
    });

    mockMoveFileInDrive.mockResolvedValue(undefined);
    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    await fileClassifier(event);

    expect(mockUpdateDocumentWithClassification).toHaveBeenCalledWith(
      expect.any(Object),
      'extracted_texts/doc456',
      expect.objectContaining({
        categoryFolderSetHash: categoryFolderSetHash(['folder-invoices']),
      })
    );
  });

  it('should record the organization state of the folder the document was filed into', async () => {
    const event = createPubSubEvent({
      firestoreDocId: 'doc123',
      fileId: 'file-123',
      fileName: 'invoice.pdf',
      extractedText: '請求書',
      confidence: 1,
    });

    const invoices = topLevel('folder-invoices', '請求書', 'YYYY-MM_発行元');
    const tree = [invoices, subfolder('folder-acme', invoices, '取引先A')];
    mockListCategoryTree.mockResolvedValue(tree);

    mockClassifyWithGemini.mockResolvedValue({
      categoryName: '請求書',
      categoryPath: ['請求書'],
      categoryFolderId: 'folder-invoices',
      confidence: 0.95,
      reasoning: 'Invoice',
      summary: '請求書です。',
    });

    await fileClassifier(event);

    expect(mockUpdateDocumentWithClassification).toHaveBeenCalledWith(
      expect.any(Object),
      'extracted_texts/doc123',
      expect.objectContaining({
        organizationFingerprint: folderOrganizationFingerprint(
          tree,
          'folder-invoices'
        ),
        namingRuleHash: namingRuleHash('YYYY-MM_発行元'),
      })
    );
  });

  it('should record no organization state for an uncategorized document', async () => {
    const event = createPubSubEvent({
      firestoreDocId: 'doc456',
      fileId: 'file-456',
      fileName: 'unknown.pdf',
      extractedText: 'Some random text',
      confidence: 1,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
    ]);
    mockClassifyWithGemini.mockResolvedValue({
      categoryName: null,
      categoryPath: null,
      categoryFolderId: null,
      confidence: 0.3,
      reasoning: 'Cannot determine category',
      summary: '不明なカテゴリの文書です。',
    });

    await fileClassifier(event);

    expect(mockUpdateDocumentWithClassification).toHaveBeenCalledWith(
      expect.any(Object),
      'extracted_texts/doc456',
      expect.objectContaining({
        organizationFingerprint: null,
        namingRuleHash: null,
      })
    );
  });

  describe('re-organization of a filed document', () => {
    const tree = [topLevel('folder-invoices', '請求書')];

    const reorganizationEvent = (
      overrides: { currentFileName?: string } = { currentFileName: 'old.pdf' }
    ) =>
      createPubSubEvent({
        firestoreDocId: 'doc123',
        fileId: 'file-123',
        fileName: 'invoice.pdf',
        extractedText: '請求書',
        confidence: 1,
        totalPages: 12,
        includedPages: 5,
        reorganization: true,
        reorganizationBatchId: 'batch-1',
        currentFolderId: 'folder-invoices',
        namingRuleHash: 'stored-rule-hash',
        ...overrides,
      });

    beforeEach(() => {
      process.env.NOTIFICATION_TOPIC = 'notification-topic';
      process.env.CALENDAR_REGISTRAR_TOPIC = 'calendar-registration-trigger';
      mockListCategoryTree.mockResolvedValue(tree);
      mockReorganizeDocument.mockResolvedValue({
        status: 'changed',
        previousFileName: 'old.pdf',
        newFileName: 'new.pdf',
      });
    });

    it('should hand the request to the re-organization path with the listed tree', async () => {
      const result = await fileClassifier(reorganizationEvent());

      expect(mockReorganizeDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'test-project',
          auth: { mockDriveAuth: true },
          categoryFolders: tree,
          pageInfo: { totalPages: 12, includedPages: 5 },
        }),
        {
          firestoreDocId: 'doc123',
          fileId: 'file-123',
          fileName: 'invoice.pdf',
          extractedText: '請求書',
          reorganizationBatchId: 'batch-1',
          currentFolderId: 'folder-invoices',
          currentFileName: 'old.pdf',
          namingRuleHash: 'stored-rule-hash',
        }
      );
      expect(result.message).toContain('Re-organization changed');
    });

    it('should not run the first-filing path', async () => {
      await fileClassifier(reorganizationEvent());

      expect(mockClassifyWithGemini).not.toHaveBeenCalled();
      expect(mockUpdateDocumentWithClassification).not.toHaveBeenCalled();
      expect(mockMoveFileInDrive).not.toHaveBeenCalled();
    });

    it('should publish neither a success notification nor a calendar registration', async () => {
      await fileClassifier(reorganizationEvent());

      expect(mockPublishMessage).not.toHaveBeenCalled();
    });

    it('should ACK a request that does not say where the file is', async () => {
      const result = await fileClassifier(
        reorganizationEvent({ currentFileName: undefined })
      );

      expect(result.skipped).toBe(true);
      expect(mockReorganizeDocument).not.toHaveBeenCalled();
    });

    it('should throw so the message is retried when the re-organization fails transiently', async () => {
      mockReorganizeDocument.mockRejectedValue(new Error('Vertex unavailable'));

      await expect(fileClassifier(reorganizationEvent())).rejects.toThrow(
        'File classification failed'
      );
    });
  });

  it('should mark the notification as a re-classification when a category now matches', async () => {
    process.env.NOTIFICATION_TOPIC = 'notification-topic';

    const event = createPubSubEvent({
      firestoreDocId: 'doc456',
      fileId: 'file-456',
      fileName: 'unknown.pdf',
      extractedText: '請求書 金額: 10000円',
      confidence: 1,
      reclassification: true,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
    ]);

    mockClassifyWithGemini.mockResolvedValue({
      categoryName: '請求書',
      categoryPath: ['請求書'],
      categoryFolderId: 'folder-invoices',
      confidence: 0.95,
      reasoning: '請求書と判断',
      summary: '請求書です。',
    });

    mockResolveRenamedFileName.mockReturnValue('2024-01-31_請求書.pdf');
    mockMoveFileInDrive.mockResolvedValue(undefined);
    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    const result = await fileClassifier(event);

    expect(result.category).toBe('請求書');
    expect(mockMoveFileInDrive).toHaveBeenCalledWith(
      expect.any(Object),
      'file-456',
      'folder-invoices',
      '2024-01-31_請求書.pdf'
    );
    expect(mockPublishMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        json: expect.objectContaining({
          reclassified: true,
          fileName: '2024-01-31_請求書.pdf',
          originalFileName: 'unknown.pdf',
        }),
      })
    );
  });

  it('should leave the file in place and send no mail when a re-classification still finds no category', async () => {
    process.env.NOTIFICATION_TOPIC = 'notification-topic';

    const event = createPubSubEvent({
      firestoreDocId: 'doc456',
      fileId: 'file-456',
      fileName: 'unknown.pdf',
      extractedText: 'Some random text',
      confidence: 1,
      reclassification: true,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
    ]);

    mockClassifyWithGemini.mockResolvedValue({
      categoryName: null,
      categoryPath: null,
      categoryFolderId: null,
      confidence: 0.3,
      reasoning: 'Cannot determine category',
      summary: '不明なカテゴリの文書です。',
    });

    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    const result = await fileClassifier(event);

    expect(result.category).toBeNull();
    expect(mockMoveFileInDrive).not.toHaveBeenCalled();
    expect(mockPublishMessage).not.toHaveBeenCalled();
    expect(mockUpdateDocumentWithClassification).toHaveBeenCalled();
  });

  it('should throw error if required environment variables are missing', async () => {
    delete process.env.CATEGORY_ROOT_FOLDER_ID;

    const event = createPubSubEvent({
      firestoreDocId: 'doc789',
      fileId: 'file-789',
      fileName: 'test.pdf',
      extractedText: 'Test content',
      confidence: 1,
    });

    await expect(fileClassifier(event)).rejects.toThrow(
      'Missing required environment variables'
    );
  });

  it('should ACK (skip) if required fields are missing without retrying', async () => {
    // Create event with missing fileName field
    const event: CloudEvent<MessagePublishedData> = {
      specversion: '1.0',
      id: 'test-event-id',
      source: 'test-source',
      type: 'google.cloud.pubsub.topic.v1.messagePublished',
      time: new Date().toISOString(),
      data: {
        data: Buffer.from(
          JSON.stringify({
            firestoreDocId: 'doc-missing',
            fileId: 'file-missing',
            extractedText: 'Test',
            confidence: 1,
          })
        ).toString('base64'),
        message_id: 'test-message-id',
        publish_time: new Date().toISOString(),
      } as unknown as MessagePublishedData,
    };

    const result = await fileClassifier(event);

    expect(result.skipped).toBe(true);
    expect(result.message).toContain('Missing required field');
  });

  describe('calendar registration trigger', () => {
    const arrangeClassified = () => {
      mockListCategoryTree.mockResolvedValue([
        topLevel('folder-school', '学校'),
      ]);
      mockClassifyWithGemini.mockResolvedValue({
        categoryName: '学校',
        categoryPath: ['学校'],
        categoryFolderId: 'folder-school',
        confidence: 0.95,
        reasoning: 'newsletter',
        summary: '学級通信です。',
      });
      mockUpdateDocumentWithClassification.mockResolvedValue(undefined);
      mockMoveFileInDrive.mockResolvedValue(undefined);
    };

    const newsletterEvent = () =>
      createPubSubEvent({
        firestoreDocId: 'doc123',
        fileId: 'file-123',
        fileName: '5月号学級通信.pdf',
        extractedText: '5月の予定',
        confidence: 1,
        modifiedTime: '2026-04-28T00:00:00.000Z',
        objectName: 'documents/abc123',
      });

    const calendarMessage = () =>
      mockPublishMessage.mock.calls.find(
        (call) => call[0].attributes?.operation === 'calendar-registration'
      )?.[0];

    it('should publish the classified category and its confidence', async () => {
      process.env.CALENDAR_REGISTRAR_TOPIC = 'calendar-registration-trigger';
      arrangeClassified();

      await fileClassifier(newsletterEvent());

      expect(calendarMessage().json).toMatchObject({
        firestoreDocId: 'doc123',
        fileId: 'file-123',
        fileName: '5月号学級通信.pdf',
        extractedText: '5月の予定',
        category: '学校',
        categoryFolderId: 'folder-school',
        classificationConfidence: 0.95,
        modifiedTime: '2026-04-28T00:00:00.000Z',
        objectName: 'documents/abc123',
      });
    });

    it('should publish even when the Drive move fails', async () => {
      process.env.CALENDAR_REGISTRAR_TOPIC = 'calendar-registration-trigger';
      arrangeClassified();
      mockMoveFileInDrive.mockRejectedValue(driveError('move failed', 403));

      const result = await fileClassifier(newsletterEvent());

      expect(result.message).toContain('file move failed');
      expect(calendarMessage()).toBeDefined();
    });

    it('should publish an unmatched category as null so the registrar skips it', async () => {
      process.env.CALENDAR_REGISTRAR_TOPIC = 'calendar-registration-trigger';
      mockListCategoryTree.mockResolvedValue([]);
      mockClassifyWithGemini.mockResolvedValue({
        categoryName: null,
        categoryPath: null,
        categoryFolderId: null,
        confidence: 0,
        reasoning: 'no match',
        summary: '不明です。',
      });
      mockUpdateDocumentWithClassification.mockResolvedValue(undefined);
      mockMoveFileInDrive.mockResolvedValue(undefined);

      await fileClassifier(newsletterEvent());

      expect(calendarMessage().json).toMatchObject({
        category: null,
        categoryFolderId: 'uncategorized-folder-id',
      });
    });

    it('should not publish when CALENDAR_REGISTRAR_TOPIC is not set', async () => {
      arrangeClassified();

      await fileClassifier(newsletterEvent());

      expect(calendarMessage()).toBeUndefined();
    });

    it('should still classify when the calendar publish fails', async () => {
      process.env.CALENDAR_REGISTRAR_TOPIC = 'calendar-registration-trigger';
      arrangeClassified();
      mockPublishMessage.mockRejectedValueOnce(new Error('publish failed'));

      const result = await fileClassifier(newsletterEvent());

      expect(result.category).toBe('学校');
      expect(mockUpdateDocumentWithClassification).toHaveBeenCalled();
    });
  });
  it('should pass the page coverage through to classification and naming', async () => {
    const event = createPubSubEvent({
      firestoreDocId: 'doc123',
      fileId: 'file-123',
      fileName: 'report.pdf',
      extractedText: '表紙のテキスト',
      confidence: 1,
      totalPages: 200,
      includedPages: 20,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-invoices', '請求書'),
    ]);
    mockClassifyWithGemini.mockResolvedValue({
      categoryName: '請求書',
      categoryPath: ['請求書'],
      categoryFolderId: 'folder-invoices',
      confidence: 0.8,
      reasoning: '表紙から判断',
      summary: '報告書',
    });
    mockMoveFileInDrive.mockResolvedValue(undefined);
    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    await fileClassifier(event);

    const pageInfo = { totalPages: 200, includedPages: 20 };
    expect(mockClassifyWithGemini).toHaveBeenCalledWith(
      'test-project',
      '表紙のテキスト',
      [topLevel('folder-invoices', '請求書')],
      pageInfo
    );
    expect(mockGenerateFileName).toHaveBeenCalledWith(
      'test-project',
      '表紙のテキスト',
      'report.pdf',
      [],
      { pageInfo, namingRule: undefined }
    );
  });

  it('should hand the destination folder description to name generation as the naming rule', async () => {
    const event = createPubSubEvent({
      firestoreDocId: 'doc123',
      fileId: 'file-123',
      fileName: 'invoice.pdf',
      extractedText: '請求書',
      confidence: 1,
    });

    mockListCategoryTree.mockResolvedValue([
      topLevel('folder-contracts', '契約書', '契約書の規則'),
      topLevel('folder-invoices', '請求書', 'YYYY-MM_発行元'),
    ]);
    mockClassifyWithGemini.mockResolvedValue({
      categoryName: '請求書',
      categoryPath: ['請求書'],
      categoryFolderId: 'folder-invoices',
      confidence: 0.9,
      reasoning: 'invoice',
      summary: '請求書',
    });
    mockMoveFileInDrive.mockResolvedValue(undefined);
    mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

    await fileClassifier(event);

    expect(mockGenerateFileName).toHaveBeenCalledWith(
      'test-project',
      '請求書',
      'invoice.pdf',
      [],
      { pageInfo: undefined, namingRule: 'YYYY-MM_発行元' }
    );
  });

  describe('nested category subfolders', () => {
    const invoices = topLevel('folder-invoices', '請求書', 'YYYY-MM_発行元');
    const vendor = subfolder('folder-vendor', invoices, '取引先A');
    const vendorYear = subfolder('folder-vendor-2026', vendor, '2026');
    const contracts = topLevel('folder-contracts', '契約書');
    const tree = [invoices, vendor, vendorYear, contracts];

    const invoiceEvent = () =>
      createPubSubEvent({
        firestoreDocId: 'doc123',
        fileId: 'file-123',
        fileName: 'invoice.pdf',
        extractedText: '請求書',
        confidence: 1,
      });

    const arrangeFiledInto = (folder: { id: string; path: string[] }) => {
      mockListCategoryTree.mockResolvedValue(tree);
      mockClassifyWithGemini.mockResolvedValue({
        categoryName: folder.path[0],
        categoryPath: folder.path,
        categoryFolderId: folder.id,
        confidence: 0.9,
        reasoning: 'invoice',
        summary: '請求書',
      });
      mockMoveFileInDrive.mockResolvedValue(undefined);
      mockUpdateDocumentWithClassification.mockResolvedValue(undefined);
    };

    const publishedMessage = (operation: string) =>
      mockPublishMessage.mock.calls.find(
        (call) => call[0].attributes?.operation === operation
      )?.[0];

    it('should offer the whole tree to the classifier', async () => {
      arrangeFiledInto(vendor);

      await fileClassifier(invoiceEvent());

      expect(mockClassifyWithGemini).toHaveBeenCalledWith(
        'test-project',
        '請求書',
        tree,
        undefined
      );
    });

    it('should move the file into the subfolder and take reference names from it', async () => {
      arrangeFiledInto(vendor);

      await fileClassifier(invoiceEvent());

      expect(mockListFileNamesInFolder).toHaveBeenCalledWith(
        expect.objectContaining({ mockDriveAuth: true }),
        'folder-vendor',
        'file-123'
      );
      expect(mockMoveFileInDrive).toHaveBeenCalledWith(
        expect.objectContaining({ mockDriveAuth: true }),
        'file-123',
        'folder-vendor',
        undefined
      );
    });

    it('should store the top-level name as the category and the full path beside it', async () => {
      arrangeFiledInto(vendorYear);

      await fileClassifier(invoiceEvent());

      expect(mockUpdateDocumentWithClassification).toHaveBeenCalledWith(
        expect.any(Object),
        'extracted_texts/doc123',
        expect.objectContaining({
          category: '請求書',
          categoryPath: ['請求書', '取引先A', '2026'],
          categoryFolderId: 'folder-vendor-2026',
        })
      );
    });

    it('should hash every folder of the tree, subfolders included', async () => {
      arrangeFiledInto(vendor);

      await fileClassifier(invoiceEvent());

      expect(mockUpdateDocumentWithClassification).toHaveBeenCalledWith(
        expect.any(Object),
        'extracted_texts/doc123',
        expect.objectContaining({
          categoryFolderSetHash: categoryFolderSetHash(
            tree.map((folder) => folder.id)
          ),
        })
      );
    });

    it('should name a file in a subfolder by the nearest rule above it', async () => {
      arrangeFiledInto(vendorYear);

      await fileClassifier(invoiceEvent());

      expect(mockGenerateFileName).toHaveBeenCalledWith(
        'test-project',
        '請求書',
        'invoice.pdf',
        [],
        { pageInfo: undefined, namingRule: 'YYYY-MM_発行元' }
      );
    });

    it('should register calendar events under the top-level category', async () => {
      process.env.CALENDAR_REGISTRAR_TOPIC = 'calendar-registration-trigger';
      arrangeFiledInto(vendor);

      await fileClassifier(invoiceEvent());

      expect(publishedMessage('calendar-registration').json).toMatchObject({
        category: '請求書',
        categoryFolderId: 'folder-vendor',
      });
    });

    it('should carry the destination path on the success notification', async () => {
      process.env.NOTIFICATION_TOPIC = 'notification-topic';
      arrangeFiledInto(vendor);

      await fileClassifier(invoiceEvent());

      expect(publishedMessage('success-notification').json).toMatchObject({
        category: '請求書',
        categoryPath: ['請求書', '取引先A'],
        destinationFolderId: 'folder-vendor',
      });
    });

    it('should leave the path off the notification for an uncategorized document', async () => {
      process.env.NOTIFICATION_TOPIC = 'notification-topic';
      mockListCategoryTree.mockResolvedValue(tree);
      mockClassifyWithGemini.mockResolvedValue({
        categoryName: null,
        categoryPath: null,
        categoryFolderId: null,
        confidence: 0.2,
        reasoning: 'no match',
        summary: 'メモ',
      });
      mockMoveFileInDrive.mockResolvedValue(undefined);
      mockUpdateDocumentWithClassification.mockResolvedValue(undefined);

      await fileClassifier(invoiceEvent());

      expect(publishedMessage('success-notification').json).not.toHaveProperty(
        'categoryPath'
      );
    });
  });
  describe('redelivery and transient move failures', () => {
    const categories = [topLevel('folder-invoices', '請求書')];
    const currentHash = categoryFolderSetHash(['folder-invoices']);
    const event = (reclassification?: boolean) =>
      createPubSubEvent({
        firestoreDocId: 'doc123',
        fileId: 'file-123',
        fileName: 'invoice.pdf',
        extractedText: '請求書',
        confidence: 1,
        ...(reclassification ? { reclassification } : {}),
      });
    const stored = {
      fileId: 'file-123',
      category: '請求書',
      categoryPath: ['請求書'],
      categoryFolderId: 'folder-invoices',
      categoryFolderSetHash: currentHash,
      classificationConfidence: 0.95,
      classificationReasoning: 'invoice',
      classifiedAt: '2026-12-30T00:00:00.000Z',
      summary: '請求書です。',
      originalFileName: 'invoice.pdf',
      renamedFileName: '請求書_2024-01.pdf',
    };
    const publishedOperations = () =>
      mockPublishMessage.mock.calls.map(
        (call) =>
          (call[0] as { attributes: { operation: string } }).attributes
            .operation
      );

    beforeEach(() => {
      process.env.NOTIFICATION_TOPIC = 'notification-trigger';
      process.env.CALENDAR_REGISTRAR_TOPIC = 'calendar-trigger';
      mockListCategoryTree.mockResolvedValue(categories);
      mockClassifyWithGemini.mockResolvedValue({
        categoryName: '請求書',
        categoryPath: ['請求書'],
        categoryFolderId: 'folder-invoices',
        confidence: 0.95,
        reasoning: 'invoice',
        summary: '請求書です。',
      });
      mockResolveRenamedFileName.mockReturnValue('請求書_2024-01.pdf');
      mockUpdateDocumentWithClassification.mockResolvedValue(undefined);
    });

    it('should skip a redelivery of a document already classified and filed with the same folders', async () => {
      mockReadStoredDocument.mockResolvedValue(stored);
      mockGetFileParents.mockResolvedValue(['folder-invoices']);

      const result = await fileClassifier(event());

      expect(result.skipped).toBe(true);
      expect(result.message).toBe('Skipped (already classified): invoice.pdf');
      expect(mockReadStoredDocument).toHaveBeenCalledWith(
        expect.any(Object),
        'extracted_texts/doc123'
      );
      expect(mockClassifyWithGemini).not.toHaveBeenCalled();
      expect(mockGenerateFileName).not.toHaveBeenCalled();
      expect(mockUpdateDocumentWithClassification).not.toHaveBeenCalled();
      expect(mockMoveFileInDrive).not.toHaveBeenCalled();
      expect(mockPublishMessage).not.toHaveBeenCalled();
    });

    it('should classify again when the category folders changed since', async () => {
      mockReadStoredDocument.mockResolvedValue({
        ...stored,
        categoryFolderSetHash: 'an-older-folder-set',
      });
      mockMoveFileInDrive.mockResolvedValue(undefined);

      const result = await fileClassifier(event(true));

      expect(result.message).toContain('Successfully classified and moved');
      expect(mockClassifyWithGemini).toHaveBeenCalledTimes(1);
      expect(mockGetFileParents).not.toHaveBeenCalled();
    });

    it('should retry a transient move failure without a success notification', async () => {
      mockMoveFileInDrive.mockRejectedValue(driveError('Backend Error', 503));

      await expect(fileClassifier(event())).rejects.toThrow(
        'File classification failed: Backend Error'
      );

      expect(mockUpdateDocumentWithClassification).toHaveBeenCalledTimes(1);
      expect(publishedOperations()).toEqual(['calendar-registration']);
    });

    it('should retry a move that failed without an HTTP answer', async () => {
      mockMoveFileInDrive.mockRejectedValue(
        Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })
      );

      await expect(fileClassifier(event())).rejects.toThrow(
        'File classification failed: socket hang up'
      );
    });

    it('should end a transient move failure and its redelivery with the file moved and one notification', async () => {
      mockMoveFileInDrive
        .mockRejectedValueOnce(driveError('Rate Limit Exceeded', 429))
        .mockResolvedValueOnce(undefined);

      await expect(fileClassifier(event())).rejects.toThrow(
        'File classification failed'
      );

      // The redelivery finds what the first attempt stored.
      const written = mockUpdateDocumentWithClassification.mock.calls[0][2];
      mockReadStoredDocument.mockResolvedValue(written);
      mockGetFileParents.mockResolvedValue(['scanned-folder-id']);

      const result = await fileClassifier(event());

      expect(result.fileMoved).toBe(true);
      expect(mockClassifyWithGemini).toHaveBeenCalledTimes(1);
      expect(mockUpdateDocumentWithClassification).toHaveBeenCalledTimes(1);
      expect(mockMoveFileInDrive).toHaveBeenCalledTimes(2);
      expect(mockMoveFileInDrive).toHaveBeenLastCalledWith(
        expect.objectContaining({ mockDriveAuth: true }),
        'file-123',
        'folder-invoices',
        '請求書_2024-01.pdf'
      );
      expect(publishedOperations()).toEqual([
        'calendar-registration',
        'success-notification',
      ]);
      expect(mockPublishMessage.mock.calls[1][0].json).toEqual({
        firestoreDocId: 'doc123',
        fileId: 'file-123',
        fileName: '請求書_2024-01.pdf',
        originalFileName: 'invoice.pdf',
        category: '請求書',
        categoryPath: ['請求書'],
        confidence: 0.95,
        reasoning: 'invoice',
        summary: '請求書です。',
        destinationFolderId: 'folder-invoices',
      });
    });

    it('should keep the permanent move failure behavior when finishing a stored classification', async () => {
      mockReadStoredDocument.mockResolvedValue(stored);
      mockGetFileParents.mockResolvedValue(['scanned-folder-id']);
      mockMoveFileInDrive.mockRejectedValue(
        driveError('insufficient permissions', 403)
      );

      const result = await fileClassifier(event());

      expect(result.fileMoved).toBe(false);
      expect(publishedOperations()).toEqual(['success-notification']);
      expect(mockPublishMessage.mock.calls[0][0].json.fileName).toBe(
        'invoice.pdf'
      );
    });
  });
});
