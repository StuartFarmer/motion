import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import {
  acceptsDate,
  dateFromLocalInput,
  dateInputValue,
  datePresets,
  formatDate,
  isDateSettings,
  timePresets,
} from '../../../packages/editor-ext/src/lib/subpages/property-date.ts';

const previousZone = process.env.TZ;
process.env.TZ = 'America/New_York';
after(() => {
  if (previousZone === undefined) delete process.env.TZ;
  else process.env.TZ = previousZone;
});

test('stores valid civil dates and UTC timestamps without normalizing invalid input', () => {
  for (const value of [
    '2028-02-29',
    '0028-02-29',
    '2028-02-29T00:15:00Z',
    '2028-02-29T23:59:59.187Z',
  ])
    assert.equal(acceptsDate(value), true, value);
  for (const value of [
    null,
    0,
    '',
    '2027-02-29',
    '2026-04-31T11:12:13Z',
    '2026-01-01T24:00:00Z',
    '2026-01-01T12:30:00',
    '2026-01-01T12:30:00-03:00',
  ])
    assert.equal(acceptsDate(value), false, String(value));
});

test('settings accept only the documented presets and relative flag', () => {
  assert.equal(isDateSettings({}), true);
  for (const date of datePresets)
    for (const time of timePresets)
      assert.equal(
        isDateSettings({
          dateFormat: date.value,
          timeFormat: time.value,
          relative: false,
        }),
        true,
      );
  for (const value of [
    null,
    [],
    false,
    new Date(),
    { dateFormat: 'relative' },
    { timeFormat: '24 hour' },
    { relative: 1 },
    { timezone: 'UTC' },
  ])
    assert.equal(isDateSettings(value), false);
});

test('formats mixed civil dates and instants in one column using viewer-local time', () => {
  const value = '2026-01-01T04:09:08.765Z';
  assert.equal(
    formatDate(value, { dateFormat: '%d/%m/%Y', timeFormat: '%H:%M' }),
    '31/12/2025 23:09',
  );
  assert.equal(
    formatDate(value, { dateFormat: '%Y/%m/%d', timeFormat: '' }),
    '2025/12/31',
  );
  assert.equal(
    formatDate('2026-01-01', { dateFormat: '%m/%d/%Y', timeFormat: '%H:%M' }),
    '01/01/2026',
  );
  assert.equal(dateInputValue(value), '2025-12-31T23:09:08.765');
  assert.equal(dateFromLocalInput(dateInputValue(value), value), value);
  assert.equal(
    dateFromLocalInput('2026-01-01T00:01:02.1'),
    '2026-01-01T05:01:02.100Z',
  );
  assert.equal(dateFromLocalInput('2026-01-01'), '2026-01-01');
  assert.equal(dateFromLocalInput(''), '');
});

test('rejects nonexistent wall times and preserves an existing fall-back occurrence', () => {
  const gap = dateFromLocalInput('2026-03-08T02:30');
  assert.equal(acceptsDate(gap), false);
  assert.equal(
    dateFromLocalInput('2026-11-01T01:15'),
    '2026-11-01T05:15:00.000Z',
  );
  const later = '2026-11-01T06:15:00.125Z';
  assert.equal(dateFromLocalInput(dateInputValue(later), later), later);
  assert.equal(
    dateFromLocalInput('2026-11-01T01:20', later),
    '2026-11-01T06:20:00.000Z',
  );
});

test('relative labels use local calendar days across the spring-forward transition', (t) => {
  t.mock.timers.enable({
    apis: ['Date'],
    now: Date.parse('2026-03-09T04:15:00Z'),
  });
  const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const settings = { relative: true, timeFormat: '' };
  assert.equal(formatDate('2026-03-08', settings), relative.format(-1, 'day'));
  assert.equal(
    formatDate('2026-03-09T03:59:59Z', settings),
    relative.format(-1, 'day'),
  );
  assert.equal(
    formatDate('2026-03-09T04:00:00Z', settings),
    relative.format(0, 'day'),
  );
});
