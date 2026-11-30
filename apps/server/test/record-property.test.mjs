import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptsPropertyValue,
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
  test(kind + ' accepts typed values and clearing a cell', () => {
    const property = { kind, options: ['Red', 'Green'] };
    const [accepted, rejected] = examples[kind];
    for (const value of [null, ...accepted])
      assert.equal(acceptsPropertyValue(property, value), true);
    for (const value of [undefined, ...rejected])
      assert.equal(acceptsPropertyValue(property, value), false);
  });
}
