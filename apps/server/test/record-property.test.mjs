import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptsPropertyValue,
  acceptsDefinition,
  convertPropertyValue,
  pageField,
  propertyKinds,
} from '../../../packages/editor-ext/src/lib/subpages/record-property.ts';

const examples = {
  text: [
    ['', 'Project brief'],
    [2, {}, 'x'.repeat(10001)],
  ],
  number: [
    [0, -1.25],
    ['12', false, Infinity, NaN],
  ],
  date: [['2028-02-29'], ['2026-02-29', '2026-04-31', '2026-1-1', 0]],
  checkbox: [
    [true, false],
    ['true', 1],
  ],
  person: [
    [['0194ef52-cccc-7777-8000-111111111111']],
    ['Not a member ID', ['Red']],
  ],
  email: [['me@example.org'], ['not an email']],
  formula: [['x^2'], [2]],
  phone: [['+41 44 123 45 67'], ['call me']],
  status: [['Red'], ['Blue', ['Red']]],
  url: [
    ['https://example.org/a', 'http://localhost:3000'],
    ['relative', 'javascript:alert(1)'],
  ],
  select: [['Red'], [['Red'], 'Missing']],
  'multi-select': [
    [['Red', 'Green'], []],
    [['Missing'], 'Red', ['Red', 'Red']],
  ],
};

for (const kind of propertyKinds) {
  if (pageField(kind)) {
    test(kind + ' always reads its value from the page', () => {
      for (const value of [null, '2028-02-29', 'Red', ['Red']])
        assert.equal(acceptsPropertyValue({ kind, options: [] }, value), false);
    });
    continue;
  }
  test(kind + ' accepts typed values and clearing a cell', () => {
    const property = { kind, options: ['Red', 'Green'] };
    const [accepted, rejected] = examples[kind];
    for (const value of [null, ...accepted])
      assert.equal(acceptsPropertyValue(property, value), true);
    for (const value of [undefined, ...rejected])
      assert.equal(acceptsPropertyValue(property, value), false);
  });
}

test('settings belong to their atom and plain definitions work without settings', () => {
  assert.ok(acceptsDefinition({ kind: 'text', options: [] }));
  assert.ok(acceptsDefinition({ kind: 'select', options: [] }));
  assert.ok(
    acceptsDefinition({
      kind: 'created-time',
      options: [],
      settings: { timeFormat: '%H:%M' },
    }),
  );
  assert.equal(
    acceptsDefinition({
      kind: 'number',
      options: [],
      settings: { timeFormat: '%H:%M' },
    }),
    false,
  );
  assert.equal(
    acceptsDefinition({
      kind: 'url',
      options: [],
      settings: { showFullUrl: 'yes' },
    }),
    false,
  );
  assert.equal(
    acceptsDefinition({ kind: 'select', options: ['A', 'A'] }),
    false,
  );
});

test('switching between choice cardinalities preserves each selection', () => {
  assert.deepEqual(convertPropertyValue('status', 'multi-select', 'Red'), [
    'Red',
  ]);
  const target = { kind: 'select', options: ['Red', 'Green'] };
  for (const values of [[], ['Red'], ['Red', 'Green']]) {
    assert.equal(
      acceptsPropertyValue(
        target,
        convertPropertyValue('multi-select', 'select', values),
      ),
      values.length <= 1,
    );
  }
});

test('Text and Number convert only whole, representable decimal values', () => {
  const number = { kind: 'number', options: [] };
  for (const [text, expected] of [
    ['0', 0],
    ['  +0012.50 ', 12.5],
    ['-.25', -0.25],
    ['3e-7', 3e-7],
  ]) {
    assert.equal(convertPropertyValue('text', 'number', text), expected);
    assert.equal(
      convertPropertyValue('number', 'text', expected),
      String(expected),
    );
  }
  for (const text of [
    '',
    ' ',
    '12 CHF',
    '0x10',
    '1,000',
    'Infinity',
    '1e500',
    '1e-500',
    '9007199254740993',
    '.1234567890123456789',
  ])
    assert.equal(
      acceptsPropertyValue(
        number,
        convertPropertyValue('text', 'number', text),
      ),
      false,
      text,
    );
  assert.equal(convertPropertyValue('text', 'number', null), null);
});
