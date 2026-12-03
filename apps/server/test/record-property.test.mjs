import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptsPropertyValue,
  acceptsDefinition,
  convertPropertyValue,
  isLookupTarget,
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
  relation: [
    [[], ['0194ef52-cccc-7777-8000-111111111111']],
    [
      'not an array',
      ['not a record'],
      [
        '0194ef52-cccc-7777-8000-111111111111',
        '0194ef52-cccc-7777-8000-111111111111',
      ],
    ],
  ],
};

for (const kind of propertyKinds) {
  if (pageField(kind) || kind === 'lookup' || kind === 'rollup') {
    test(kind + ' always derives its value on read', () => {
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

test('model definitions require canonical references and operation-specific settings', () => {
  const id = '0194ef52-cccc-7777-8000-111111111111';
  const accepts = (kind, settings, options = []) =>
    acceptsDefinition({ kind, options, settings });
  assert.ok(accepts('relation', { targetPageId: id, targetBlockId: id }));
  assert.ok(
    accepts('relation', {
      targetPageId: id,
      targetBlockId: id,
      relationLimit: 1,
    }),
  );
  assert.equal(
    accepts('relation', {
      targetPageId: id,
      targetBlockId: id,
      relationLimit: 2,
    }),
    false,
  );
  assert.ok(
    accepts('lookup', { relationPropertyId: id, targetPropertyId: id }),
  );
  assert.ok(accepts('rollup', { relationPropertyId: id, operation: 'count' }));
  for (const operation of ['sum', 'average', 'min', 'max'])
    assert.ok(
      accepts('rollup', {
        relationPropertyId: id,
        targetPropertyId: id,
        operation,
      }),
    );
  for (const [kind, settings] of [
    ['relation', { targetPageId: id }],
    ['relation', { targetPageId: id, targetBlockId: id.toUpperCase() }],
    ['lookup', { targetPageId: id, targetPropertyId: id }],
    [
      'lookup',
      { relationPropertyId: id, targetPropertyId: id, operation: 'sum' },
    ],
    ['rollup', { relationPropertyId: id, operation: 'sum' }],
    [
      'rollup',
      { relationPropertyId: id, operation: 'count', targetPropertyId: id },
    ],
    ['rollup', { relationPropertyId: id, operation: 'invalid' }],
  ])
    assert.equal(accepts(kind, settings), false);
  assert.equal(
    accepts('relation', { targetPageId: id, targetBlockId: id }, ['A']),
    false,
  );
  const links = Array.from(
    { length: 101 },
    (_, index) => '0194ef52-cccc-7777-8000-' + String(index).padStart(12, '0'),
  );
  const relation = { kind: 'relation', options: [] };
  assert.ok(acceptsPropertyValue(relation, links.slice(0, 100)));
  assert.equal(acceptsPropertyValue(relation, links), false);
  assert.equal(
    acceptsPropertyValue(
      { ...relation, settings: { relationLimit: 1 } },
      links.slice(0, 2),
    ),
    false,
  );
  assert.deepEqual(propertyKinds.filter(isLookupTarget).sort(), [
    'checkbox',
    'date',
    'email',
    'multi-select',
    'number',
    'phone',
    'select',
    'status',
    'text',
    'url',
  ]);
});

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
