import {
  acceptsChoice,
  defaultStatusOptions,
  defaultStatusSettings,
  validatesChoiceSettings,
  type ChoiceKind,
  type ChoiceSettings,
} from './property-choice.ts';
import {
  acceptsDate,
  isDateSettings,
  type DateSettings,
} from './property-date.ts';
import {
  acceptsText,
  isNumberSettings,
  type NumberSettings,
} from './property-scalar.ts';
import {
  isModelProperty,
  isModelSettings,
  isRelationValue,
  type ModelKind,
  type ModelSettings,
} from './property-model.ts';
export {
  isModelProperty,
  isLookupTarget,
  isRelationValue,
  rollupOperations,
  type ModelKind,
  type ModelSettings,
  type RollupOperation,
} from './property-model.ts';

type Atom = 'text' | 'number' | 'datetime' | 'choice' | 'boolean' | 'model';
type PageField = 'createdAt' | 'updatedAt' | 'creatorId' | 'lastUpdatedById';

// Kinds choose the stored atom and, for read-only properties, its source on the record page.
export const propertyTypes = {
  text: { atom: 'text', label: 'Text' },
  number: { atom: 'number', label: 'Number' },
  select: { atom: 'choice', label: 'Select' },
  'multi-select': { atom: 'choice', label: 'Multi-select' },
  status: { atom: 'choice', label: 'Status' },
  date: { atom: 'datetime', label: 'Date' },
  person: { atom: 'choice', label: 'Person' },
  checkbox: { atom: 'boolean', label: 'Checkbox' },
  url: { atom: 'text', label: 'URL' },
  phone: { atom: 'text', label: 'Phone' },
  email: { atom: 'text', label: 'Email' },
  formula: { atom: 'text', label: 'Formula (LaTeX)' },
  relation: { atom: 'model', label: 'Relation' },
  lookup: { atom: 'model', label: 'Lookup' },
  rollup: { atom: 'model', label: 'Rollup' },
  'created-time': {
    atom: 'datetime',
    label: 'Created time',
    source: 'createdAt',
  },
  'edited-time': {
    atom: 'datetime',
    label: 'Last edited time',
    source: 'updatedAt',
  },
  'created-by': { atom: 'choice', label: 'Created by', source: 'creatorId' },
  'edited-by': {
    atom: 'choice',
    label: 'Last edited by',
    source: 'lastUpdatedById',
  },
} as const satisfies Record<
  string,
  { atom: Atom; label: string; source?: PageField }
>;

export type PropertyKind = keyof typeof propertyTypes;
type KindsOf<A extends Atom> = {
  [K in PropertyKind]: (typeof propertyTypes)[K]['atom'] extends A ? K : never;
}[PropertyKind];
export function isPropertyAtom<A extends Atom>(
  kind: PropertyKind,
  atom: A,
): kind is KindsOf<A> {
  return propertyTypes[kind]?.atom === atom;
}
export const propertyKinds = Object.keys(propertyTypes) as PropertyKind[];
export type PropertyValue = string | number | boolean | string[] | null;
export type PropertySettings = ChoiceSettings &
  NumberSettings &
  ModelSettings &
  DateSettings & { showFullUrl?: boolean };
type SettingsFor<K extends PropertyKind> = K extends ModelKind
  ? ModelSettings
  : K extends ChoiceKind
    ? ChoiceSettings
    : K extends 'number'
      ? NumberSettings
      : (typeof propertyTypes)[K]['atom'] extends 'datetime'
        ? DateSettings
        : K extends 'url'
          ? { showFullUrl?: boolean }
          : Record<string, never>;

export type RecordProperty<K extends PropertyKind = PropertyKind> =
  K extends PropertyKind
    ? {
        id: string;
        name: string;
        kind: K;
        options: string[];
        settings?: SettingsFor<K>;
        revision: number;
      }
    : never;

export type PropertyDefinition = {
  kind: PropertyKind;
  options: string[];
  settings?: PropertySettings;
};

export const legacyStatusPropertyId = 'f29b1742-7f81-4477-a2ae-c10beeff03dd';

export function pageTitleProperty(databaseId: string): RecordProperty<'text'> {
  return {
    id: databaseId,
    name: 'Name',
    kind: 'text',
    options: [],
    revision: 1,
  };
}

export function pageField(kind: PropertyKind): PageField | undefined {
  const type = propertyTypes[kind];
  return 'source' in type ? type.source : undefined;
}

// Option-backed choices are distinct from user references resolved in the workspace.
export function isChoiceProperty(
  kind: PropertyKind,
): kind is 'select' | 'multi-select' | 'status' {
  return kind === 'select' || kind === 'multi-select' || kind === 'status';
}

export function changePropertyKind(
  current: PropertyDefinition,
  kind: PropertyKind,
): PropertyDefinition {
  if (current.kind === kind) return current;
  if (
    isChoiceProperty(kind) &&
    isChoiceProperty(current.kind) &&
    current.options.length
  ) {
    const meta = current.settings?.optionMeta?.map(
      ({ group, ...option }) => option,
    );
    return {
      kind,
      options: current.options,
      settings: meta ? { optionMeta: meta } : {},
    };
  }
  if (kind === 'status')
    return {
      kind,
      options: defaultStatusOptions,
      settings: defaultStatusSettings,
    };
  if (
    isPropertyAtom(kind, 'datetime') &&
    isPropertyAtom(current.kind, 'datetime')
  )
    return { kind, options: [], settings: current.settings };
  return { kind, options: [] };
}

export function hasOptions(
  property: RecordProperty,
): property is RecordProperty<'select' | 'multi-select' | 'status'> {
  return isChoiceProperty(property.kind);
}

export function newChoices(
  property: PropertyDefinition,
  value: unknown,
): string[] {
  if (!isChoiceProperty(property.kind)) return [];
  const keys: unknown[] = Array.isArray(value) ? value : [value];
  return keys.filter(
    (key): key is string =>
      typeof key === 'string' && !property.options.includes(key),
  );
}

// Compare decimal values without losing significant digits to JavaScript number rounding.
function decimalKey(text: string): string | undefined {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match || (!match[2] && !match[3])) return undefined;
  const fraction = match[3] ?? '';
  const digits = (match[2] + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const exponent = Number(match[4] ?? 0) + digits.length - fraction.length;
  return (
    (match[1] === '-' ? '-' : '') + digits.replace(/0+$/, '') + 'e' + exponent
  );
}

export function convertPropertyValue(
  from: PropertyKind,
  to: PropertyKind,
  value: PropertyValue,
): PropertyValue {
  if (from === 'number' && to === 'text' && typeof value === 'number')
    return String(value);
  if (from === 'text' && to === 'number' && typeof value === 'string') {
    const text = value.trim();
    const number = Number(text);
    if (
      Number.isFinite(number) &&
      decimalKey(text) === decimalKey(String(number))
    )
      return number;
  }
  if (!isChoiceProperty(from) || !isChoiceProperty(to)) return value;
  if (to === 'multi-select' && typeof value === 'string') return [value];
  if (to !== 'multi-select' && Array.isArray(value) && value.length <= 1)
    return value[0] ?? null;
  return value;
}

export function acceptsDefinition({
  kind,
  options,
  settings = {},
}: PropertyDefinition): boolean {
  if (
    !Object.hasOwn(propertyTypes, kind) ||
    !Array.isArray(options) ||
    !settings ||
    typeof settings !== 'object' ||
    Array.isArray(settings)
  )
    return false;
  if (isChoiceProperty(kind) || kind === 'person')
    return validatesChoiceSettings(kind, options, settings);
  if (options.length) return false;
  if (isModelProperty(kind)) return isModelSettings(kind, settings);
  if (isPropertyAtom(kind, 'datetime')) return isDateSettings(settings);
  if (kind === 'number') return isNumberSettings(settings);
  if (kind === 'url')
    return (
      Object.keys(settings).every((k) => k === 'showFullUrl') &&
      (settings.showFullUrl === undefined ||
        typeof settings.showFullUrl === 'boolean')
    );
  return !Object.keys(settings).length;
}

export function acceptsPropertyValue(
  { kind, options, settings = {} }: PropertyDefinition,
  value: unknown,
): value is PropertyValue {
  if (
    !Object.hasOwn(propertyTypes, kind) ||
    pageField(kind) ||
    kind === 'lookup' ||
    kind === 'rollup'
  )
    return false;
  if (value === null) return true;
  if (kind === 'relation')
    return (
      isRelationValue(value) &&
      (settings.relationLimit !== 1 || value.length <= 1)
    );
  if (isChoiceProperty(kind) || kind === 'person')
    return acceptsChoice(kind, options, settings, value);
  switch (kind) {
    case 'date':
      return acceptsDate(value);
    case 'checkbox':
      return typeof value === 'boolean';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    default:
      return isPropertyAtom(kind, 'text') && acceptsText(kind, value);
  }
}
