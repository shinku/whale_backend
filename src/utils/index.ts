/**
 * 删除obj种值为null火鹤undefined的key
 * @param obj
 */
export const ObjectNonNull = (obj: { [key: string]: any }) => {
  Object.keys(obj).forEach(k => {
    if ([null, undefined].includes(obj[k])) {
      delete obj[k];
    }
  });
  return obj;
};

/**
 * 用户手机号脱敏：13812345678 -> 138****5678
 */
export function maskMobile(value: string | null | undefined) {
  const mobile = String(value || '').trim();
  if (!/^1\d{10}$/.test(mobile)) {
    return mobile || null;
  }
  return `${mobile.slice(0, 3)}****${mobile.slice(-4)}`;
}
