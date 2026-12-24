import { createHash } from 'crypto';
import { existsSync, readdirSync, readFileSync } from 'fs';
import { dirname, join, relative } from 'path';
import type { drive_v3 } from 'googleapis';
import {
  CategoryFolder,
  categoryFolderSetHash,
  folderOrganizationFingerprint,
  listCategorySubtree,
  listCategoryTree,
  resolveNamingRule,
} from 'autonyan-shared';

// The table is generated from the Lean model in spec/lean; see its README.

type VectorFolder = [id: string, parentId: string, description: string | null];

interface QueryResult {
  folderId: string;
  subtree: string[];
  namingRule: string | null;
}

interface QueryCase {
  tree: VectorFolder[];
  results: QueryResult[];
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

interface ReorderCase {
  base: VectorFolder[];
  results: QueryResult[];
  variants: { change: string; tree: VectorFolder[] }[];
}

interface FolderSetCase {
  ids: string[];
  comparisons: { ids: string[]; sameHash: boolean }[];
}

type VectorDriveFolder = [
  id: string,
  parentId: string,
  name: string,
  description: string | null,
];

type VectorListed = [
  id: string,
  parentId: string,
  description: string | null,
  path: string[],
];

interface ListingCase {
  drive: VectorDriveFolder[];
  listing: VectorListed[];
}

interface Vectors {
  queries: QueryCase[];
  fingerprintPairs: PairCase[];
  reorderings: ReorderCase[];
  folderSets: FolderSetCase[];
  listings: ListingCase[];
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

const vectorsPath = findVectors();
const vectors = JSON.parse(readFileSync(vectorsPath, 'utf8')) as Vectors;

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

// Small pages so that every multi-folder level also goes through pagination.
const PAGE_SIZE = 2;

// Answers files.list the way Drive does for the queries listCategoryTree
// makes: the folders whose parent is named in the query, in the order the case
// lists them, a page at a time.
function fakeDrive(folders: VectorDriveFolder[]): drive_v3.Drive {
  const list = async (params: { q: string; pageToken?: string }) => {
    const parents = [...params.q.matchAll(/'([^']+)' in parents/g)].map(
      (m) => m[1]
    );
    const matching = folders.filter(([, parentId]) =>
      parents.includes(parentId)
    );
    const start = Number(params.pageToken ?? 0);
    const end = start + PAGE_SIZE;
    return {
      data: {
        files: matching
          .slice(start, end)
          .map(([id, parentId, name, description]) => ({
            id,
            name,
            parents: [parentId],
            ...(description !== null ? { description } : {}),
          })),
        nextPageToken: end < matching.length ? String(end) : undefined,
      },
    };
  };
  return { files: { list } } as unknown as drive_v3.Drive;
}

const describeTree = (tree: VectorFolder[]): string =>
  tree.map(([id, parentId]) => `${id}<${parentId}`).join(' ') || '(empty)';

describe('category tree against the Lean model', () => {
  it('should load a non-trivial table', () => {
    expect(vectors.queries.length).toBeGreaterThan(100);
    expect(vectors.fingerprintPairs.length).toBeGreaterThan(10);
    expect(vectors.reorderings.length).toBeGreaterThan(10);
    expect(vectors.folderSets.length).toBeGreaterThan(10);
    expect(vectors.listings.length).toBeGreaterThan(10);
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

  describe.each(
    vectors.reorderings.map((c, i) => [i, describeTree(c.base), c])
  )('reordering case %i: %s', (_index, _label, { base, results, variants }) => {
    const baseFolders = toCategoryFolders(base);

    it.each(variants.map((v) => [v.change, v.tree]))(
      'should give the same answers when listed in %s',
      (change, tree) => {
        const folders = toCategoryFolders(tree);
        for (const { folderId, subtree, namingRule } of results) {
          // Only membership is order independent; the subtree comes back in
          // the order of the listing.
          expect({
            change,
            folderId,
            subtree: listCategorySubtree(folders, folderId)
              .map((f) => f.id)
              .sort(),
            namingRule: resolveNamingRule(folders, folderId) ?? null,
            fingerprint: folderOrganizationFingerprint(folders, folderId),
          }).toEqual({
            change,
            folderId,
            subtree: [...subtree].sort(),
            namingRule,
            fingerprint: folderOrganizationFingerprint(baseFolders, folderId),
          });
        }
      }
    );
  });

  describe.each(vectors.folderSets.map((c, i) => [i, c.ids.join(','), c]))(
    'folder set case %i: [%s]',
    (_index, _label, { ids, comparisons }) => {
      it('should give the same set hash exactly when the model does', () => {
        for (const other of comparisons) {
          expect({
            ids: other.ids,
            same:
              categoryFolderSetHash(ids) === categoryFolderSetHash(other.ids),
          }).toEqual({ ids: other.ids, same: other.sameHash });
        }
      });
    }
  );

  describe.each(
    vectors.listings.map((c, i) => [
      i,
      c.drive.map(([id, parentId]) => `${id}<${parentId}`).join(' '),
      c,
    ])
  )('listing case %i: %s', (_index, _label, { drive, listing }) => {
    it('should list the same folders in the same order', async () => {
      const listed = await listCategoryTree(fakeDrive(drive), 'root');
      expect(
        listed.map((f) => [f.id, f.parentId, f.description ?? null, f.path])
      ).toEqual(listing);
    });
  });
});

// npm run spec:lean records a digest of every Lean source and of the table it
// generated. A mismatch means the model changed without regenerating the
// table, or the table was edited by hand; neither needs Lean to detect.
describe('generated table', () => {
  const specDir = dirname(dirname(vectorsPath));
  const sha256 = (path: string): string =>
    createHash('sha256').update(readFileSync(path)).digest('hex');

  const stamped = readFileSync(
    join(specDir, 'vectors', 'category-tree.sources'),
    'utf8'
  )
    .trim()
    .split('\n')
    .map((line) => {
      const [digest, path] = line.split(/\s+/);
      return { path, digest };
    });

  const leanSources = (
    readdirSync(join(specDir, 'lean'), {
      recursive: true,
      withFileTypes: true,
    }) as { name: string; parentPath: string; isFile(): boolean }[]
  )
    .filter(
      (entry) =>
        entry.isFile() &&
        !relative(specDir, entry.parentPath).split('/').includes('.lake') &&
        (entry.name.endsWith('.lean') ||
          entry.name === 'lean-toolchain' ||
          entry.name === 'lakefile.toml')
    )
    .map((entry) => relative(specDir, join(entry.parentPath, entry.name)))
    .sort();

  it('should be stamped with every Lean source', () => {
    expect(
      stamped
        .map(({ path }) => path)
        .filter((p) => p !== 'vectors/category-tree.json')
        .sort()
    ).toEqual(leanSources);
  });

  it('should match the sources and the table it was generated with', () => {
    expect(
      stamped.map(({ path }) => ({ path, digest: sha256(join(specDir, path)) }))
    ).toEqual(stamped);
  });
});
