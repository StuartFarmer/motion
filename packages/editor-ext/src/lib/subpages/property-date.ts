export type DateSettings = {
  dateFormat?: string;
  timeFormat?: string;
  relative?: boolean;
};

export const datePresets = [
  { label: 'Full date', value: '%B %-d, %Y' },
  { label: 'Short date', value: '%b %-d, %Y' },
  { label: 'Month/Day/Year', value: '%m/%d/%Y' },
  { label: 'Day/Month/Year', value: '%d/%m/%Y' },
  { label: 'Year/Month/Day', value: '%Y/%m/%d' },
] as const;

export const timePresets = [
  { label: '12 hour', value: '%-I:%M %p' },
  { label: '24 hour', value: '%H:%M' },
  { label: 'Hidden', value: '' },
] as const;

export function isDateSettings(input: unknown): input is DateSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const prototype = Object.getPrototypeOf(input);
  if (prototype !== null && prototype !== Object.prototype) return false;
  return Object.entries(input).every(([key, value]) => {
    if (key === 'dateFormat') return datePresets.some((p) => p.value === value);
    if (key === 'timeFormat') return timePresets.some((p) => p.value === value);
    return key === 'relative' && typeof value === 'boolean';
  });
}

export function acceptsDate(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)?$/.test(value)
  )
    return false;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return false;
  const iso = date.toISOString();
  if (value.length === 10) return iso.slice(0, 10) === value;
  return iso === value || iso.replace('.000Z', 'Z') === value;
}

const pad = (value: number, width = 2) => String(value).padStart(width, '0');

function localCivilDay(date: Date) {
  const day = new Date(0);
  day.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
  return day;
}

function localTimestamp(date: Date) {
  return (
    localCivilDay(date).toISOString().split('T')[0] +
    'T' +
    [date.getHours(), date.getMinutes(), date.getSeconds()]
      .map((n) => pad(n))
      .join(':') +
    '.' +
    pad(date.getMilliseconds(), 3)
  );
}

export function dateInputValue(value: string): string {
  return acceptsDate(value) && value.length > 10
    ? localTimestamp(new Date(value))
    : value;
}

// An invalid local draft is returned verbatim so the caller can show it and block saving.
export function dateFromLocalInput(input: string, previous?: string): string {
  const match =
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(
      input,
    );
  if (!match) return input;
  const local =
    match[1] + ':' + (match[2] ?? '00') + '.' + (match[3] ?? '').padEnd(3, '0');
  const date = new Date(local);
  // The native parser advances nonexistent spring-forward times and overflowing dates.
  if (!Number.isFinite(date.getTime()) || localTimestamp(date) !== local)
    return input;
  if (acceptsDate(previous) && previous.length > 10) {
    // Preserve the original side of a fall-back overlap when editing an existing instant.
    const difference =
      new Date(previous).getTimezoneOffset() - date.getTimezoneOffset();
    const candidate = new Date(date.getTime() + difference * 60_000);
    if (localTimestamp(candidate) === local) return candidate.toISOString();
  }
  return date.toISOString();
}

const longMonth = new Intl.DateTimeFormat(undefined, {
  month: 'long',
  calendar: 'gregory',
  timeZone: 'UTC',
});
const shortMonth = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  calendar: 'gregory',
  timeZone: 'UTC',
});
const dayPeriod = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  hour12: true,
  timeZone: 'UTC',
});
const relativeDays = new Intl.RelativeTimeFormat(undefined, {
  numeric: 'auto',
});

export function formatDate(value: string, settings: DateSettings = {}): string {
  if (!acceptsDate(value)) return value;
  const date = new Date(value);
  const hasTime = value.length > 10;
  const day = hasTime ? localCivilDay(date) : date;
  const layout = settings.dateFormat ?? datePresets[0].value;
  let display = layout.replace(/%(-d|[YmbBd])/g, (_, token: string) => {
    switch (token) {
      case 'Y': {
        const year = day.getUTCFullYear();
        return year < 0 ? '-' + pad(-year, 4) : pad(year, 4);
      }
      case 'm':
        return pad(day.getUTCMonth() + 1);
      case 'd':
        return pad(day.getUTCDate());
      case '-d':
        return String(day.getUTCDate());
      case 'B':
        return longMonth.format(day);
      default:
        return shortMonth.format(day);
    }
  });
  if (settings.relative) {
    // Subtract civil day numbers so a daylight-saving change still counts as one day.
    const days =
      (day.getTime() - localCivilDay(new Date()).getTime()) / 86_400_000;
    display = relativeDays.format(days, 'day');
  }
  const time = settings.timeFormat ?? timePresets[0].value;
  if (!hasTime || !time) return display;
  const hour = date.getHours();
  const clock = time.replace(/%(-I|[HMp])/g, (_, token: string) => {
    switch (token) {
      case 'H':
        return pad(hour);
      case 'M':
        return pad(date.getMinutes());
      case '-I':
        return String(hour % 12 || 12);
      default:
        return (
          dayPeriod
            .formatToParts(Date.UTC(2000, 0, 1, hour))
            .find((part) => part.type === 'dayPeriod')?.value ?? ''
        );
    }
  });
  return display + ' ' + clock;
}
