import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptsText,
  formatNumber,
  isNumberSettings,
  numberFormatLabels,
} from '../../../packages/editor-ext/src/lib/subpages/property-scalar.ts';

test('number settings accept only supported display options', () => {
  assert.ok(isNumberSettings({}));
  for (const numberFormat of Object.keys(numberFormatLabels))
    assert.ok(isNumberSettings({ numberFormat }));
  for (const showAs of ['number', 'bar', 'ring'])
    assert.ok(isNumberSettings({ showAs, decimalPlaces: 0 }));
  for (const value of [
    null,
    false,
    [],
    new Date(),
    { format: 'USD' },
    { numberFormat: 'toString' },
    { numberFormat: 'BAD' },
    { showAs: 'pie' },
    { decimalPlaces: 6 },
    { decimalPlaces: -1 },
    { decimalPlaces: 0.5 },
    { decimalPlaces: '2' },
  ])
    assert.equal(isNumberSettings(value), false);
});

test('number formats preserve default precision and round the display only', () => {
  const value = 12345.6789123456;
  assert.equal(formatNumber(value), String(value));
  assert.equal(
    formatNumber(value, { numberFormat: 'separated' }),
    value.toLocaleString(undefined, { maximumSignificantDigits: 21 }),
  );
  for (const showAs of ['number', 'bar', 'ring']) {
    assert.equal(
      formatNumber(value, { showAs, decimalPlaces: 5 }),
      value.toLocaleString(undefined, {
        useGrouping: false,
        minimumFractionDigits: 5,
        maximumFractionDigits: 5,
      }),
    );
  }
  assert.equal(formatNumber(-3.7, { decimalPlaces: 0 }), '-4');
  assert.equal(
    formatNumber(0.125, { numberFormat: 'percent' }),
    (0.125).toLocaleString(undefined, {
      style: 'percent',
      maximumFractionDigits: 1,
    }),
  );
  for (const currency of ['USD', 'JPY'])
    assert.equal(
      formatNumber(42, { numberFormat: currency }),
      (42).toLocaleString(undefined, { style: 'currency', currency }),
    );
});

test('text and LaTeX are bounded strings', () => {
  for (const kind of ['text', 'formula']) {
    for (const source of ['', String.raw`x = \frac{1}{2}`, 'x'.repeat(10000)])
      assert.ok(acceptsText(kind, source));
    for (const source of ['x'.repeat(10001), 1, true, null, ['x']])
      assert.equal(acceptsText(kind, source), false);
  }
});

test('link presets accept valid addresses and preserve existing HTTP URLs', () => {
  for (const [kind, valid, invalid] of [
    [
      'url',
      [
        'https://example.org/a',
        'http://localhost:3000',
        'https://例子.example/a%20b',
      ],
      [
        '/relative',
        '',
        'javascript:alert(1)',
        'data:text/plain,test',
        'https://example.org/' + 'x'.repeat(2048),
      ],
    ],
    [
      'email',
      ['user.name+notes@example.org', 'a@example.co.uk'],
      [
        'user',
        'two@@example.org',
        'a..b@example.org',
        'a@.test',
        'a@example.org\nbcc:another@example.org',
        'a'.repeat(65) + '@example.org',
      ],
    ],
    [
      'phone',
      ['555-0123', '+34 932 12 34 56', '(415) 555-2671'],
      ['12', 'no digits', 'tel:+4155552671', '123&456', '1'.repeat(16)],
    ],
  ]) {
    for (const value of valid) assert.ok(acceptsText(kind, value), value);
    for (const value of [null, {}, 42, ...invalid])
      assert.equal(acceptsText(kind, value), false);
  }
});
