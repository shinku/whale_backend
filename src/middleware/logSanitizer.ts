const BASE64_OMITTED = '[base64 omitted]';
const DATA_URL_BASE64_PATTERN =
  /data:[^;,]+(?:;[^,]*)?;base64,[A-Za-z0-9+/=]+/gi;
const BASE64_FIELD_PATTERN = /base64|media_?id|data_?url|screenshot/i;
const BARE_BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const MIN_BARE_BASE64_LENGTH = 128;

function isBase64Field(key: string) {
  return BASE64_FIELD_PATTERN.test(key);
}

function isBareBase64(value: string) {
  const compact = value.trim();
  return (
    compact.length >= MIN_BARE_BASE64_LENGTH &&
    compact.length % 4 !== 1 &&
    BARE_BASE64_PATTERN.test(compact)
  );
}

function sanitizeString(value: string, forceBase64: boolean) {
  if (forceBase64) {
    return BASE64_OMITTED;
  }

  const withoutDataUrls = value.replace(
    DATA_URL_BASE64_PATTERN,
    BASE64_OMITTED
  );
  if (withoutDataUrls !== value) {
    return withoutDataUrls;
  }

  return isBareBase64(value) ? BASE64_OMITTED : value;
}

export function sanitizeLogValue(
  value: unknown,
  forceBase64 = false,
  seen = new WeakSet<object>()
): unknown {
  if (typeof value === 'string') {
    return sanitizeString(value, forceBase64);
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value;
  }
  if (Buffer.isBuffer(value)) {
    return '[buffer omitted]';
  }
  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);

  const toJSON = (value as { toJSON?: unknown }).toJSON;
  if (typeof toJSON === 'function') {
    try {
      const jsonValue = toJSON.call(value);
      if (jsonValue !== value) {
        return sanitizeLogValue(jsonValue, forceBase64, seen);
      }
    } catch {
      // 继续按普通对象处理
    }
  }

  if (Array.isArray(value)) {
    return value.map(item => sanitizeLogValue(item, forceBase64, seen));
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    sanitized[key] = sanitizeLogValue(
      item,
      forceBase64 || isBase64Field(key),
      seen
    );
  }
  return sanitized;
}

export function serializeLogValue(value: unknown) {
  try {
    return JSON.stringify(sanitizeLogValue(value)) ?? 'undefined';
  } catch (error) {
    return JSON.stringify({
      error: '[unserializable]',
      message: error instanceof Error ? error.message : String(error),
    });
  }
}
