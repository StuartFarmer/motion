import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptsChoice,
  choiceColor,
  defaultStatusOptions,
  defaultStatusSettings,
  optionLabel,
  optionMetadata,
  validatesChoiceSettings,
} from '../../../packages/editor-ext/src/lib/subpages/property-choice.ts';

test('reordering and renaming options preserve stored choices, including object property names', () => {
  const options = ['toString', '__proto__', 'foo_bar'];
  const settings = {
    optionMeta: [{ key: '__proto__', label: 'On hold', color: 'red' }],
  };
  assert.equal(validatesChoiceSettings('select', options, settings), true);
  assert.equal(optionLabel('__proto__', settings), 'On hold');
  assert.deepEqual(optionMetadata('toString', settings), {});
  assert.equal(choiceColor('__proto__', options.toReversed(), settings), 'red');
  assert.equal(
    acceptsChoice('select', options.toReversed(), settings, '__proto__'),
    true,
  );
  assert.equal(
    acceptsChoice('multi-select', options, settings, ['__proto__', 'toString']),
    true,
  );
  assert.equal(acceptsChoice('select', options, settings, 'On hold'), false);
  assert.equal(
    acceptsChoice('multi-select', options, settings, ['foo_bar', 'foo_bar']),
    false,
  );
});

test('status uses one key and permits a default from any group', () => {
  assert.equal(
    validatesChoiceSettings(
      'status',
      defaultStatusOptions,
      defaultStatusSettings,
    ),
    true,
  );
  assert.equal(
    validatesChoiceSettings('status', defaultStatusOptions, {
      ...defaultStatusSettings,
      defaultStatus: 'Done',
    }),
    true,
  );
  assert.equal(
    acceptsChoice(
      'status',
      defaultStatusOptions,
      defaultStatusSettings,
      'Not started',
    ),
    true,
  );
  assert.equal(
    acceptsChoice('status', defaultStatusOptions, defaultStatusSettings, null),
    true,
  );
  assert.equal(
    acceptsChoice('status', defaultStatusOptions, defaultStatusSettings, [
      'Done',
    ]),
    false,
  );
});

test('settings and option metadata reject stale keys, duplicate names and unrelated fields', () => {
  for (const settings of [
    null,
    [],
    { personLimit: 1 },
    { defaultStatus: 'B' },
    { x: true },
    { optionMeta: {} },
    { optionMeta: [{ key: 'A' }, { key: 'A' }] },
    { optionMeta: [null] },
    { optionMeta: [{ key: 'A', group: 'Bad' }] },
    { optionMeta: [{ key: 'B' }] },
    { optionMeta: [{ key: 'A', role: 'admin' }] },
    { optionMeta: [{ key: 'A', color: 'stripe' }] },
  ]) {
    assert.equal(validatesChoiceSettings('status', ['A'], settings), false);
  }
  for (const options of [
    [''],
    ['  '],
    ['A\0'],
    ['\ud800'],
    ['A', 'A'],
    ['X'.repeat(81)],
  ]) {
    assert.equal(validatesChoiceSettings('select', options, {}), false);
  }
  assert.equal(
    validatesChoiceSettings('select', ['A', 'B'], {
      optionMeta: [{ key: 'B', label: 'A' }],
    }),
    false,
  );
  assert.equal(
    validatesChoiceSettings('select', ['A'], {
      optionMeta: [{ key: 'A', group: 'Complete' }],
    }),
    false,
  );
  assert.equal(
    validatesChoiceSettings('select', ['A'], { defaultStatus: 'A' }),
    false,
  );
  assert.equal(validatesChoiceSettings('select', ['A', 'a', '🌿'], {}), true);
});

test('person stores unique canonical workspace IDs as an array at either cardinality', () => {
  const ids = [
    '78ec4fa9-06da-4814-913f-fe32c5c054db',
    '019024dd-d735-7ad4-a400-8e9b1bf3c222',
  ];
  const settings = { personDefault: 'creator', personLimit: 1 };
  assert.equal(validatesChoiceSettings('person', [], settings), true);
  assert.equal(
    validatesChoiceSettings('person', [], { personLimit: 2 }),
    false,
  );
  assert.equal(
    validatesChoiceSettings('person', [], { personDefault: ids[0] }),
    false,
  );
  assert.equal(validatesChoiceSettings('person', ['stray'], {}), false);
  assert.equal(acceptsChoice('person', [], {}, ids), true);
  assert.equal(acceptsChoice('person', [], settings, ids.slice(1)), true);
  assert.equal(acceptsChoice('person', [], settings, ids), false);
  for (const value of [
    ids[0],
    [ids[0], ids[0]],
    ['unknown'],
    [ids[0].toUpperCase()],
  ]) {
    assert.equal(acceptsChoice('person', [], {}, value), false);
  }
});
