const SAFE_IANA_TIMEZONE_REGEX = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/;

/**
 * Validates that a timezone string is both a safe IANA identifier and recognized by Intl.
 */
export function isValidTimeZone(timeZone: string): boolean {
  if (!SAFE_IANA_TIMEZONE_REGEX.test(timeZone)) {
    return false;
  }
  try {
    Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Formats a Date into `YYYY-MM-DD` calendar date in the specified IANA timezone.
 */
export function formatDateInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;

  if (!year || !month || !day) {
    throw new Error(`Failed to format date in timezone: ${timeZone}`);
  }
  return `${year}-${month}-${day}`;
}

/**
 * Shifts a `YYYY-MM-DD` calendar date string by `deltaDays` without local/UTC drift.
 */
export function shiftYmd(ymd: string, deltaDays: number): string {
  const [yStr, mStr, dStr] = ymd.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  return new Date(Date.UTC(year, month - 1, day + deltaDays)).toISOString().slice(0, 10);
}

function getTimeZoneOffsetMs(utcInstant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(utcInstant);

  const readPart = (type: string): number =>
    Number(parts.find((p) => p.type === type)?.value ?? '0');

  const localAsUtcMs = Date.UTC(
    readPart('year'),
    readPart('month') - 1,
    readPart('day'),
    readPart('hour') % 24,
    readPart('minute'),
    readPart('second'),
  );
  const roundedUtcMs = Math.floor(utcInstant.getTime() / 1000) * 1000;
  return localAsUtcMs - roundedUtcMs;
}

/**
 * Returns the exact UTC Date representing `00:00:00.000` on `YYYY-MM-DD` in `timeZone`.
 */
export function getDayStartUtc(ymd: string, timeZone: string): Date {
  const [yStr, mStr, dStr] = ymd.split('-');
  const utcGuessMs = Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr), 0, 0, 0, 0);
  const offset1 = getTimeZoneOffsetMs(new Date(utcGuessMs), timeZone);
  const candidate = new Date(utcGuessMs - offset1);
  const offset2 = getTimeZoneOffsetMs(candidate, timeZone);
  return new Date(utcGuessMs - offset2);
}

/**
 * Returns the exact UTC Date representing `23:59:59.999` on `YYYY-MM-DD` in `timeZone`.
 */
export function getDayEndUtc(ymd: string, timeZone: string): Date {
  const nextDayStart = getDayStartUtc(shiftYmd(ymd, 1), timeZone);
  return new Date(nextDayStart.getTime() - 1);
}
