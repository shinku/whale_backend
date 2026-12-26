import {
  sanitizeLogValue,
  serializeLogValue,
} from '../../src/middleware/logSanitizer';

describe('logSanitizer', () => {
  it('omits base64 fields, data URLs and long bare base64 strings', () => {
    const bareBase64 = Buffer.from('x'.repeat(200)).toString('base64');
    const payload = {
      media_id: 'data:image/png;base64,AAAA',
      base64_list: ['short-value', 'AAAA'],
      imageBase64: 'short',
      screenshot: 'short',
      normal: 'keep this value',
      nested: {
        html: '<img src="data:image/jpeg;base64,BBBB">',
        raw: bareBase64,
      },
    };

    expect(sanitizeLogValue(payload)).toEqual({
      media_id: '[base64 omitted]',
      base64_list: ['[base64 omitted]', '[base64 omitted]'],
      imageBase64: '[base64 omitted]',
      screenshot: '[base64 omitted]',
      normal: 'keep this value',
      nested: {
        html: '<img src="[base64 omitted]">',
        raw: '[base64 omitted]',
      },
    });
  });

  it('handles circular values and bigint values', () => {
    const value: Record<string, any> = { count: BigInt(12) };
    value.self = value;

    expect(JSON.parse(serializeLogValue(value))).toEqual({
      count: '12',
      self: '[Circular]',
    });
  });
});
