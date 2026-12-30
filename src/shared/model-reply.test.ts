import { extractJsonObject, replyText } from './index';

describe('replyText', () => {
  it('returns the text of the first part of the first candidate', () => {
    expect(
      replyText({
        candidates: [
          { content: { parts: [{ text: 'first' }, { text: 'second' }] } },
          { content: { parts: [{ text: 'other' }] } },
        ],
      })
    ).toBe('first');
  });

  it.each([
    ['no candidates', {}],
    ['an empty candidate list', { candidates: [] }],
    ['a candidate without content', { candidates: [{}] }],
    ['a part without text', { candidates: [{ content: { parts: [{}] } }] }],
  ])('returns undefined for %s', (_label, response) => {
    expect(replyText(response)).toBeUndefined();
  });
});

describe('extractJsonObject', () => {
  it('parses a bare object', () => {
    expect(extractJsonObject('{"a":1}')).toEqual({ a: 1 });
  });

  it('parses the object in a fenced json block', () => {
    expect(
      extractJsonObject('Here you go:\n```json\n{"a": {"b": 2}}\n```\nDone.')
    ).toEqual({ a: { b: 2 } });
  });

  it('parses an object with text around it', () => {
    expect(extractJsonObject('Answer: {"a": "x"} (end)')).toEqual({ a: 'x' });
  });

  it('returns undefined when the reply contains no object', () => {
    expect(extractJsonObject('no json here')).toBeUndefined();
  });

  it('throws a SyntaxError when the object is not valid JSON', () => {
    expect(() => extractJsonObject('{"a": }')).toThrow(SyntaxError);
  });
});
