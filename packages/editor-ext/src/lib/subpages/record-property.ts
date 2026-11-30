export const propertyKinds = [
  'text',
  'number',
  'date',
  'checkbox',
  'url',
  'select',
  'multi-select',
] as const;
export type PropertyKind = (typeof propertyKinds)[number];
export type PropertyValue = string | number | boolean | string[] | null;

export type RecordProperty = {
  id: string;
  name: string;
  kind: PropertyKind;
  options: string[];
  revision: number;
};

// Property IDs are scoped to a database. Old boards use this property until a group is chosen.
export const legacyStatusPropertyId = 'f29b1742-7f81-4477-a2ae-c10beeff03dd';

// The database ID identifies its page-title column. Its values always live on the child pages.
export function pageTitleProperty(databaseId: string): RecordProperty {
  return { id: databaseId, name: 'Name', kind: 'text', options: [], revision: 1 };
}

export function isChoiceProperty(kind: PropertyKind) {
  return kind === 'select' || kind === 'multi-select';
}

export function acceptsPropertyValue(
  property: Pick<RecordProperty, 'kind' | 'options'>,
  value: unknown,
): value is PropertyValue {
  if (value === null) return true;
  switch (property.kind) {
    case 'text':
      return typeof value === 'string' && value.length <= 10000;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'checkbox':
      return typeof value === 'boolean';
    case 'date': {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
        return false;
      const date = new Date(value + 'T00:00:00Z');
      return (
        Number.isFinite(date.getTime()) &&
        date.toISOString().slice(0, 10) === value
      );
    }
    case 'url':
      if (typeof value !== 'string' || value.length > 2048) return false;
      try {
        return ['http:', 'https:'].includes(new URL(value).protocol);
      } catch {
        return false;
      }
    case 'select':
      return typeof value === 'string' && property.options.includes(value);
    case 'multi-select':
      return (
        Array.isArray(value) &&
        value.length <= property.options.length &&
        new Set(value).size === value.length &&
        value.every((item) => property.options.includes(item))
      );
  }
}
