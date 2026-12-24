import { Firestore } from '@google-cloud/firestore';
import { Topic } from '@google-cloud/pubsub';
import {
  CategoryFolder,
  DriveAuth,
  folderOrganizationFingerprint,
  namingRuleHash,
} from 'autonyan-shared';
import { sweepFiledDocuments } from './reorganization';

jest.mock('./drive-operations');

const mockGetFileState = jest.fn();

interface StoredDocument {
  fileId?: string;
  fileName?: string;
  originalFileName?: string;
  renamedFileName?: string | null;
  organizationFingerprint?: string;
  namingRuleHash?: string;
  extractedText?: string;
  confidence?: number;
  totalPages?: number;
  includedPages?: number;
}

describe('sweepFiledDocuments', () => {
  const invoices: CategoryFolder = {
    id: 'folder-invoices',
    name: '請求書',
    path: ['請求書'],
    parentId: 'root',
    description: 'YYYY-MM_発行元',
  };
  const contracts: CategoryFolder = {
    id: 'folder-contracts',
    name: '契約書',
    path: ['契約書'],
    parentId: 'root',
  };
  const tree = [invoices, contracts];

  const currentFingerprint = folderOrganizationFingerprint(
    tree,
    'folder-invoices'
  );
  const previousRuleHash = namingRuleHash('YYYYMMDD_発行元');

  const filed = (overrides: StoredDocument = {}): StoredDocument => ({
    fileId: 'file-123',
    fileName: 'scan.pdf',
    originalFileName: 'scan.pdf',
    renamedFileName: '20260115_ネコ商会.pdf',
    organizationFingerprint: 'stale-fingerprint',
    namingRuleHash: previousRuleHash,
    extractedText: '請求書 本文',
    confidence: 0.9,
    ...overrides,
  });

  let mockPublishMessage: jest.Mock;
  let mockUpdate: jest.Mock;
  let mockWhere: jest.Mock;
  let mockSelect: jest.Mock;
  let documentsByFolder: Record<string, StoredDocument[]>;
  let callOrder: string[];
  // Where each document is filed now, by document ID, when the classifier has
  // moved it since the sweep queried it.
  let movedTo: Record<string, string>;

  const sweep = (limit = 50, categoryFolders = tree) =>
    sweepFiledDocuments({
      firestore: {
        collection: jest.fn().mockReturnValue({ where: mockWhere }),
        runTransaction: async (
          update: (transaction: object) => Promise<void>
        ) =>
          update({
            getAll: async (ref: { categoryFolderId: () => string }) => [
              {
                get: (field: string) =>
                  field === 'categoryFolderId'
                    ? ref.categoryFolderId()
                    : undefined,
              },
            ],
            update: (
              ref: { update: (fields: object) => void },
              fields: object
            ) => ref.update(fields),
          }),
      } as unknown as Firestore,
      topic: { publishMessage: mockPublishMessage } as unknown as Topic,
      auth: {} as DriveAuth,
      categoryFolders,
      limit,
      batchId: 'batch-1',
    });

  beforeEach(() => {
    jest.clearAllMocks();

    // eslint-disable-next-line @typescript-eslint/no-require-imports, no-undef
    require('./drive-operations').getFileState = mockGetFileState;

    callOrder = [];
    documentsByFolder = {};
    movedTo = {};

    mockPublishMessage = jest.fn().mockImplementation(() => {
      callOrder.push('publish');
      return Promise.resolve('message-id');
    });
    mockUpdate = jest.fn().mockImplementation((fields: object) => {
      callOrder.push(`update:${Object.keys(fields).join(',')}`);
      return Promise.resolve();
    });

    mockSelect = jest.fn();
    mockWhere = jest
      .fn()
      .mockImplementation((_field: string, _op: string, folderId: string) => ({
        select: mockSelect.mockReturnValue({
          get: jest.fn().mockResolvedValue({
            docs: (documentsByFolder[folderId] ?? []).map((data, index) => ({
              id: `${folderId}-doc-${index}`,
              data: () => data,
              ref: {
                update: mockUpdate,
                get: jest.fn().mockResolvedValue({ data: () => data }),
                categoryFolderId: () =>
                  movedTo[`${folderId}-doc-${index}`] ?? folderId,
              },
            })),
          }),
        }),
      }));

    mockGetFileState.mockResolvedValue({
      name: '20260115_ネコ商会.pdf',
      parents: ['folder-invoices'],
    });
  });

  it('should query each category folder for the documents filed in it', async () => {
    await sweep();

    expect(mockWhere).toHaveBeenCalledWith(
      'categoryFolderId',
      '==',
      'folder-invoices'
    );
    expect(mockWhere).toHaveBeenCalledWith(
      'categoryFolderId',
      '==',
      'folder-contracts'
    );
  });

  it('should leave the extracted text out of the triage query', async () => {
    await sweep();

    expect(mockSelect.mock.calls[0]).not.toContain('extractedText');
  });

  it("should republish a document whose folder's fingerprint has changed", async () => {
    documentsByFolder['folder-invoices'] = [
      filed({ totalPages: 12, includedPages: 5 }),
    ];

    const result = await sweep();

    expect(mockPublishMessage).toHaveBeenCalledWith({
      json: {
        firestoreDocId: 'folder-invoices-doc-0',
        fileId: 'file-123',
        fileName: 'scan.pdf',
        extractedText: '請求書 本文',
        confidence: 0.9,
        totalPages: 12,
        includedPages: 5,
        reorganization: true,
        reorganizationBatchId: 'batch-1',
        currentFolderId: 'folder-invoices',
        currentFileName: '20260115_ネコ商会.pdf',
        namingRuleHash: previousRuleHash,
      },
      attributes: { operation: 'file-reorganization', fileId: 'file-123' },
    });
    expect(result).toEqual({ candidates: 1, republished: 1, skipped: 0 });
  });

  it('should record the pending request before publishing and the fingerprint after', async () => {
    documentsByFolder['folder-invoices'] = [filed()];

    await sweep();

    expect(callOrder).toEqual([
      'update:reorganization',
      'publish',
      'update:organizationFingerprint',
    ]);
    expect(mockUpdate).toHaveBeenNthCalledWith(1, {
      reorganization: {
        batchId: 'batch-1',
        folderId: 'folder-invoices',
        folderPath: ['請求書'],
        requestedAt: expect.any(String),
        status: 'pending',
        reported: false,
      },
    });
    expect(mockUpdate).toHaveBeenNthCalledWith(2, {
      organizationFingerprint: currentFingerprint,
    });
  });

  it('should keep the fingerprint the classifier stored when it has already moved the document', async () => {
    documentsByFolder['folder-invoices'] = [filed()];
    mockPublishMessage.mockImplementation(async () => {
      callOrder.push('publish');
      movedTo['folder-invoices-doc-0'] = 'folder-elsewhere';
      return 'message-id';
    });

    const result = await sweep();

    expect(callOrder).toEqual(['update:reorganization', 'publish']);
    expect(result).toEqual({ candidates: 1, republished: 1, skipped: 0 });
  });

  it('should republish nothing and write nothing while the folder is unchanged', async () => {
    documentsByFolder['folder-invoices'] = [
      filed({ organizationFingerprint: currentFingerprint }),
    ];

    const result = await sweep();

    expect(mockPublishMessage).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockGetFileState).not.toHaveBeenCalled();
    expect(result).toEqual({ candidates: 0, republished: 0, skipped: 0 });
  });

  describe('a document filed before fingerprints were recorded', () => {
    const acme: CategoryFolder = {
      id: 'folder-acme',
      name: '取引先A',
      path: ['請求書', '取引先A'],
      parentId: 'folder-invoices',
    };
    const nestedTree = [invoices, acme, contracts];
    const currentRuleHash = namingRuleHash('YYYY-MM_発行元');

    beforeEach(() => {
      documentsByFolder['folder-invoices'] = [
        filed({
          organizationFingerprint: undefined,
          namingRuleHash: undefined,
        }),
      ];
    });

    it("should be adopted under the folder's current state when the folder has no subfolders", async () => {
      const result = await sweep();

      expect(mockPublishMessage).not.toHaveBeenCalled();
      expect(mockGetFileState).not.toHaveBeenCalled();
      expect(mockUpdate).toHaveBeenCalledTimes(1);
      expect(mockUpdate).toHaveBeenCalledWith({
        organizationFingerprint: currentFingerprint,
        namingRuleHash: currentRuleHash,
      });
      expect(result).toEqual({ candidates: 0, republished: 0, skipped: 0 });
    });

    it('should be republished without a naming rule hash when the folder has subfolders', async () => {
      const result = await sweep(50, nestedTree);

      expect(mockPublishMessage).toHaveBeenCalledTimes(1);
      const { json } = mockPublishMessage.mock.calls[0][0];
      expect(json).toMatchObject({
        firestoreDocId: 'folder-invoices-doc-0',
        reorganization: true,
        currentFolderId: 'folder-invoices',
      });
      expect(json).not.toHaveProperty('namingRuleHash');
      expect(result).toEqual({ candidates: 1, republished: 1, skipped: 0 });
    });

    it("should record the folder's current naming rule before publishing", async () => {
      await sweep(50, nestedTree);

      expect(callOrder).toEqual([
        'update:reorganization,namingRuleHash',
        'publish',
        'update:organizationFingerprint',
      ]);
      expect(mockUpdate).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ namingRuleHash: currentRuleHash })
      );
      expect(mockUpdate).toHaveBeenNthCalledWith(2, {
        organizationFingerprint: folderOrganizationFingerprint(
          nestedTree,
          'folder-invoices'
        ),
      });
    });

    it('should be adopted where it is when the user has changed the file by hand', async () => {
      mockGetFileState.mockResolvedValue({
        name: '手で付けた名前.pdf',
        parents: ['folder-invoices'],
      });

      const result = await sweep(50, nestedTree);

      expect(mockPublishMessage).not.toHaveBeenCalled();
      expect(mockUpdate).toHaveBeenCalledTimes(1);
      expect(mockUpdate).toHaveBeenCalledWith({
        organizationFingerprint: folderOrganizationFingerprint(
          nestedTree,
          'folder-invoices'
        ),
        namingRuleHash: currentRuleHash,
      });
      expect(result).toEqual({ candidates: 1, republished: 0, skipped: 1 });
    });
  });

  it('should accept a file that still has its original name', async () => {
    documentsByFolder['folder-invoices'] = [filed({ renamedFileName: null })];
    mockGetFileState.mockResolvedValue({
      name: 'scan.pdf',
      parents: ['folder-invoices'],
    });

    const result = await sweep();

    expect(result.republished).toBe(1);
    expect(mockPublishMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        json: expect.objectContaining({ currentFileName: 'scan.pdf' }),
      })
    );
  });

  describe('files the user has changed by hand', () => {
    const expectLeftAlone = async (): Promise<void> => {
      const result = await sweep();

      expect(mockPublishMessage).not.toHaveBeenCalled();
      // The fingerprint is still recorded, so the file is not looked at again
      // until the folder changes once more.
      expect(mockUpdate).toHaveBeenCalledTimes(1);
      expect(mockUpdate).toHaveBeenCalledWith({
        organizationFingerprint: currentFingerprint,
      });
      expect(result).toEqual({ candidates: 1, republished: 0, skipped: 1 });
    };

    beforeEach(() => {
      documentsByFolder['folder-invoices'] = [filed()];
    });

    it('should skip a file that was moved to another folder', async () => {
      mockGetFileState.mockResolvedValue({
        name: '20260115_ネコ商会.pdf',
        parents: ['some-other-folder'],
      });

      await expectLeftAlone();
    });

    it('should skip a file that was renamed', async () => {
      mockGetFileState.mockResolvedValue({
        name: '手で付けた名前.pdf',
        parents: ['folder-invoices'],
      });

      await expectLeftAlone();
    });

    it('should skip a file that no longer exists', async () => {
      mockGetFileState.mockResolvedValue(null);

      await expectLeftAlone();
    });
  });

  it('should skip a document without stored extracted text', async () => {
    documentsByFolder['folder-invoices'] = [filed({ extractedText: '' })];

    const result = await sweep();

    expect(mockPublishMessage).not.toHaveBeenCalled();
    expect(result).toEqual({ candidates: 1, republished: 0, skipped: 1 });
  });

  it('should stop at the limit and leave the rest for the next sweep', async () => {
    documentsByFolder['folder-invoices'] = [filed(), filed(), filed()];

    const result = await sweep(2);

    expect(result.republished).toBe(2);
    expect(mockPublishMessage).toHaveBeenCalledTimes(2);
    // The third document keeps its stale fingerprint.
    expect(
      mockUpdate.mock.calls.filter(
        ([fields]) => 'organizationFingerprint' in fields
      )
    ).toHaveLength(2);
  });

  it('should query nothing when the limit is already used up', async () => {
    documentsByFolder['folder-invoices'] = [filed()];

    const result = await sweep(0);

    expect(mockWhere).not.toHaveBeenCalled();
    expect(result.republished).toBe(0);
  });
});
