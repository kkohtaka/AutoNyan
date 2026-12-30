import { buildClassificationRequest, pageCoverage } from './index';

describe('buildClassificationRequest', () => {
  const base = {
    firestoreDocId: 'doc-1',
    fileId: 'file-1',
    fileName: 'a.pdf',
    extractedText: 'text',
    confidence: 0.9,
  };

  it('keeps both page counts when both are numbers', () => {
    expect(
      buildClassificationRequest({ ...base, totalPages: 30, includedPages: 20 })
    ).toEqual({ ...base, totalPages: 30, includedPages: 20 });
  });

  it.each([
    ['neither is stored', {}],
    ['only totalPages is stored', { totalPages: 30 }],
    ['a count is not a number', { totalPages: '30', includedPages: 20 }],
  ])('drops the page counts when %s', (_label, pages) => {
    const request = buildClassificationRequest({ ...base, ...pages });
    expect(request).toEqual(base);
    expect('totalPages' in request).toBe(false);
    expect('includedPages' in request).toBe(false);
  });

  it('passes the other fields through unchanged', () => {
    expect(
      buildClassificationRequest({
        ...base,
        reorganization: true,
        reorganizationBatchId: 'batch-1',
      })
    ).toEqual({
      ...base,
      reorganization: true,
      reorganizationBatchId: 'batch-1',
    });
  });
});

describe('pageCoverage', () => {
  it('returns both counts when present', () => {
    expect(pageCoverage({ totalPages: 30, includedPages: 20 })).toEqual({
      totalPages: 30,
      includedPages: 20,
    });
  });

  it('returns undefined when either is missing', () => {
    expect(pageCoverage({ totalPages: 30 })).toBeUndefined();
    expect(pageCoverage({})).toBeUndefined();
  });
});
