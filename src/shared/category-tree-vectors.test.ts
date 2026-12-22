import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { CategoryFolder } from './category-folders';
import { resolveNamingRule } from './folder-description';
import {
  folderOrganizationFingerprint,
  listCategorySubtree,
} from './folder-organization';

// The table is generated from the Lean model in spec/lean; see its README.

type VectorFolder = [id: string, parentId: string, description: string | null];

interface QueryCase {
  tree: VectorFolder[];
  results: {
    folderId: string;
    subtree: string[];
    namingRule: string | null;
  }[];
}

interface PairCase {
  base: VectorFolder[];
  variants: {
    change: string;
    folderId: string;
    sameFingerprint: boolean;
    variant: VectorFolder[];
  }[];
}

interface Vectors {
  queries: QueryCase[];
  fingerprintPairs: PairCase[];
}

const VECTORS_FILE = join('spec', 'vectors', 'category-tree.json');

// Searched upward because the build copies this directory into each function.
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

const vectors = JSON.parse(readFileSync(findVectors(), 'utf8')) as Vectors;

// Drive omits an empty description, so a missing one is left out rather than
// set to undefined. Name and path are not read by the functions under test.
function toCategoryFolders(tree: VectorFolder[]): CategoryFolder[] {
  return tree.map(([id, parentId, description]) => ({
    id,
    name: id,
    path: [id],
    parentId,
    ...(description !== null ? { description } : {}),
  }));
}

const describeTree = (tree: VectorFolder[]): string =>
  tree.map(([id, parentId]) => `${id}<${parentId}`).join(' ') || '(empty)';

describe('category tree against the Lean model', () => {
  it('should load a non-trivial table', () => {
    expect(vectors.queries.length).toBeGreaterThan(100);
    expect(vectors.fingerprintPairs.length).toBeGreaterThan(10);
  });

  describe.each(vectors.queries.map((c, i) => [i, describeTree(c.tree), c]))(
    'query case %i: %s',
    (_index, _label, { tree, results }) => {
      const folders = toCategoryFolders(tree);

      it('should select the same subtree', () => {
        for (const { folderId, subtree } of results) {
          expect({
            folderId,
            subtree: listCategorySubtree(folders, folderId).map((f) => f.id),
          }).toEqual({ folderId, subtree });
        }
      });

      it('should resolve the same naming rule', () => {
        for (const { folderId, namingRule } of results) {
          expect({
            folderId,
            namingRule: resolveNamingRule(folders, folderId) ?? null,
          }).toEqual({ folderId, namingRule });
        }
      });
    }
  );

  describe.each(
    vectors.fingerprintPairs.map((c, i) => [i, describeTree(c.base), c])
  )('fingerprint case %i: %s', (_index, _label, { base, variants }) => {
    const baseFolders = toCategoryFolders(base);

    it('should change the fingerprint exactly when the model does', () => {
      for (const { change, folderId, sameFingerprint, variant } of variants) {
        const same =
          folderOrganizationFingerprint(baseFolders, folderId) ===
          folderOrganizationFingerprint(toCategoryFolders(variant), folderId);
        expect({ change, folderId, same }).toEqual({
          change,
          folderId,
          same: sameFingerprint,
        });
      }
    });
  });
});
