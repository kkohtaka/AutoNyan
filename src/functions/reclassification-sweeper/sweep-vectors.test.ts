import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { Firestore } from '@google-cloud/firestore';
import { Topic } from '@google-cloud/pubsub';
import {
  CategoryFolder,
  categoryFolderSetHash,
  DriveAuth,
  folderOrganizationFingerprint,
  namingRuleHash,
  resolveNamingRule,
} from 'autonyan-shared';
import { sweepFiledDocuments } from './reorganization';

// The table is generated from the Lean model in spec/lean; see its README.

jest.mock('./drive-operations');

type VectorFolder = [id: string, parentId: string, description: string | null];

type SweepDoc = [
  folderId: string,
  fingerprinted: boolean,
  action: 'upToDate' | 'adopt' | 'reevaluate' | 'notVisited',
  renames: [destinationId: string, renamed: boolean][],
];

interface SweepCase {
  change: string;
  before: VectorFolder[];
  after: VectorFolder[];
  uncategorizedDue: boolean;
  docs: SweepDoc[];
}

const VECTORS_FILE = join('spec', 'vectors', 'category-tree.json');

function findVectors(): string {
  for (let dir = __dirname; ; dir = dirname(dir)) {
    const candidate = join(dir, VECTORS_FILE);
    if (existsSync(candidate)) {
      return candidate;
    }
    if (dirname(dir) === dir) {
      throw new Error(`${VECTORS_FILE} not found above ${__dirname}`);
    }
  }
}

const sweeps = (
  JSON.parse(readFileSync(findVectors(), 'utf8')) as { sweeps: SweepCase[] }
).sweeps;

function toCategoryFolders(tree: VectorFolder[]): CategoryFolder[] {
  return tree.map(([id, parentId, description]) => ({
    id,
    name: id,
    path: [id],
    parentId,
    ...(description !== null ? { description } : {}),
  }));
}

const describeCase = (c: SweepCase): string =>
  `${c.change}: ${JSON.stringify(c.before)} -> ${JSON.stringify(c.after)}`;

describe('sweep decisions against the Lean model', () => {
  const mockGetFileState = jest.fn();

  beforeEach(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports, no-undef
    require('./drive-operations').getFileState = mockGetFileState;
  });

  // Every document is filed as the classifier leaves it under the old tree,
  // and still where and as it was left, so the only reason to pass it over is
  // the folder's state.
  it.each(sweeps.map((c) => [describeCase(c), c] as const))(
    '%s',
    async (_name, c) => {
      const before = toCategoryFolders(c.before);
      const after = toCategoryFolders(c.after);

      const docs = c.docs.map(([folderId, fingerprinted], index) => ({
        id: `doc-${index}`,
        folderId,
        data: {
          fileId: `file-${index}`,
          fileName: 'scan.pdf',
          originalFileName: 'scan.pdf',
          renamedFileName: `renamed-${index}.pdf`,
          extractedText: 'text',
          // An unfingerprinted document may still carry a rule hash from
          // before fingerprints were recorded; the model says it is ignored.
          namingRuleHash: namingRuleHash(resolveNamingRule(before, folderId)),
          ...(fingerprinted
            ? {
                organizationFingerprint: folderOrganizationFingerprint(
                  before,
                  folderId
                ),
              }
            : {}),
        },
        update: jest.fn().mockResolvedValue(undefined),
      }));

      mockGetFileState.mockImplementation(
        async (_auth: DriveAuth, fileId: string) => {
          const doc = docs.find((d) => d.data.fileId === fileId);
          return { name: doc?.data.renamedFileName, parents: [doc?.folderId] };
        }
      );

      const where = jest
        .fn()
        .mockImplementation(
          (_field: string, _op: string, folderId: string) => ({
            select: () => ({
              get: async () => ({
                docs: docs
                  .filter((d) => d.folderId === folderId)
                  .map((d) => ({
                    id: d.id,
                    data: () => d.data,
                    ref: {
                      categoryFolderId: () => d.folderId,
                      update: d.update,
                      get: async () => ({ data: () => d.data }),
                    },
                  })),
              }),
            }),
          })
        );
      const publishMessage = jest.fn().mockResolvedValue('message-id');

      await sweepFiledDocuments({
        firestore: {
          collection: () => ({ where }),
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
        topic: { publishMessage } as unknown as Topic,
        auth: {} as DriveAuth,
        categoryFolders: after,
        limit: docs.length + 1,
        batchId: 'batch',
      });

      const published = publishMessage.mock.calls.map(
        ([message]) => message.json as Record<string, unknown>
      );

      c.docs.forEach(([folderId, fingerprinted, action], index) => {
        const doc = docs[index];
        const message = published.find((m) => m.firestoreDocId === doc.id);
        const outcome = { folderId, fingerprinted, action };

        switch (action) {
          case 'upToDate':
          case 'notVisited':
            expect({
              ...outcome,
              message,
              updates: doc.update.mock.calls,
            }).toEqual({ ...outcome, message: undefined, updates: [] });
            break;
          case 'adopt':
            expect({
              ...outcome,
              message,
              updates: doc.update.mock.calls,
            }).toEqual({
              ...outcome,
              message: undefined,
              updates: [
                [
                  {
                    organizationFingerprint: folderOrganizationFingerprint(
                      after,
                      folderId
                    ),
                    namingRuleHash: namingRuleHash(
                      resolveNamingRule(after, folderId)
                    ),
                  },
                ],
              ],
            });
            break;
          case 'reevaluate':
            // The rule the document's name was made under travels with it
            // only when it was recorded; that is what lets the classifier
            // decide on a rename (checked against the same table in the
            // classifier's suite).
            expect({
              ...outcome,
              currentFolderId: message?.currentFolderId,
              namingRuleHash: message?.namingRuleHash,
            }).toEqual({
              ...outcome,
              currentFolderId: folderId,
              namingRuleHash: fingerprinted
                ? doc.data.namingRuleHash
                : undefined,
            });
            break;
        }
      });
    }
  );

  it.each(sweeps.map((c) => [describeCase(c), c] as const))(
    'uncategorized: %s',
    (_name, c) => {
      const stored = categoryFolderSetHash(c.before.map(([id]) => id));
      const current = categoryFolderSetHash(c.after.map(([id]) => id));
      expect(stored !== current).toBe(c.uncategorizedDue);
    }
  );
});
