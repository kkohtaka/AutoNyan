import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { Firestore } from '@google-cloud/firestore';
import {
  CategoryFolder,
  DriveAuth,
  folderOrganizationFingerprint,
  namingRuleHash,
  resolveNamingRule,
} from 'autonyan-shared';
import { reorganizeDocument } from './reorganization';

// The table is generated from the Lean model in spec/lean; see its README.

jest.mock('./classification');
jest.mock('./drive-operations');
jest.mock('./firestore-operations');
jest.mock('./rename');

type VectorFolder = [id: string, parentId: string, description: string | null];

type SweepDoc = [
  folderId: string,
  fingerprinted: boolean,
  action: string,
  renames: [destinationId: string, renamed: boolean][],
];

interface SweepCase {
  change: string;
  before: VectorFolder[];
  after: VectorFolder[];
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

// One case per re-evaluated document and destination the classifier may pick.
const reevaluations = sweeps.flatMap((c) =>
  c.docs.flatMap(([folderId, fingerprinted, , renames]) =>
    renames.map(
      ([destinationId, renamed]) =>
        [
          `${c.change}: ${JSON.stringify(c.before)} -> ${JSON.stringify(c.after)}, ` +
            `${fingerprinted ? '' : 'un'}fingerprinted in ${folderId}, filed in ${destinationId}`,
          { c, folderId, fingerprinted, destinationId, renamed, renames },
        ] as const
    )
  )
);

describe('re-organization against the Lean model', () => {
  const mockClassifyWithGemini = jest.fn();
  const mockGenerateFileName = jest.fn();
  const mockRecordReorganizationOutcome = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    /* eslint-disable @typescript-eslint/no-require-imports, no-undef */
    require('./classification').classifyWithGemini = mockClassifyWithGemini;
    const driveOps = require('./drive-operations');
    driveOps.listFileNamesInFolder = jest.fn().mockResolvedValue([]);
    driveOps.moveFileInDrive = jest.fn().mockResolvedValue(undefined);
    const firestoreOps = require('./firestore-operations');
    firestoreOps.recordOrganizationHistory = jest.fn();
    firestoreOps.recordReorganizationOutcome = mockRecordReorganizationOutcome;
    const rename = require('./rename');
    rename.generateFileName = mockGenerateFileName;
    rename.resolveRenamedFileName = jest.fn().mockReturnValue('new.pdf');
    /* eslint-enable @typescript-eslint/no-require-imports, no-undef */

    mockGenerateFileName.mockResolvedValue({
      fileName: 'new',
      confidence: 0.9,
      reasoning: 'rule',
    });
  });

  // The request is the one the sweeper sends: the rule hash recorded when the
  // document was filed under the old tree, and only if it was recorded.
  it.each(reevaluations)(
    '%s',
    async (
      _name,
      { c, folderId, fingerprinted, destinationId, renamed, renames }
    ) => {
      const before = toCategoryFolders(c.before);
      const after = toCategoryFolders(c.after);

      mockClassifyWithGemini.mockResolvedValue({
        categoryName: destinationId,
        categoryPath: [destinationId],
        categoryFolderId: destinationId,
        confidence: 0.9,
        reasoning: 'fits',
        summary: 'summary',
      });

      await reorganizeDocument(
        {
          projectId: 'project',
          auth: {} as DriveAuth,
          firestore: {} as Firestore,
          categoryFolders: after,
        },
        {
          firestoreDocId: 'doc',
          fileId: 'file',
          fileName: 'scan.pdf',
          extractedText: 'text',
          reorganizationBatchId: 'batch',
          currentFolderId: folderId,
          currentFileName: 'current.pdf',
          ...(fingerprinted
            ? {
                namingRuleHash: namingRuleHash(
                  resolveNamingRule(before, folderId)
                ),
              }
            : {}),
        }
      );

      const offered =
        mockClassifyWithGemini.mock.calls.length > 0
          ? (mockClassifyWithGemini.mock.calls[0][2] as CategoryFolder[]).map(
              (f) => f.id
            )
          : [folderId];
      const outcome = mockRecordReorganizationOutcome.mock.calls[0][2];

      const moved = destinationId !== folderId;

      expect({
        offered: [...offered].sort(),
        renamed: mockGenerateFileName.mock.calls.length > 0,
        // A moved document carries its new folder's fingerprint, so the next
        // sweep finds it up to date (filed_upToDate in the model); one left in
        // place gets the sweeper's own.
        newFolderFingerprint: outcome.newFolder?.organizationFingerprint,
      }).toEqual({
        offered: renames.map(([id]) => id).sort(),
        renamed,
        newFolderFingerprint: moved
          ? folderOrganizationFingerprint(after, destinationId)
          : undefined,
      });
    }
  );
});
