import { maskMobile } from '../../src/utils';

describe('maskMobile', () => {
  it('masks the middle four digits of a mobile number', () => {
    expect(maskMobile('13812345678')).toBe('138****5678');
  });

  it('preserves null and empty values', () => {
    expect(maskMobile(null)).toBeNull();
    expect(maskMobile('')).toBeNull();
  });

  it('does not alter non-standard phone values', () => {
    expect(maskMobile('12345')).toBe('12345');
  });
});
