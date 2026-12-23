import type { PropertyKind } from './record-property.ts';

export type ModelKind = 'relation' | 'lookup' | 'rollup';
export const rollupOperations = [
  'count',
  'sum',
  'average',
  'min',
  'max',
] as const;
export type RollupOperation = (typeof rollupOperations)[number];
export type ModelSettings = {
  targetPageId?: string;
  targetBlockId?: string;
  relationLimit?: 1;
  relationPropertyId?: string;
  targetPropertyId?: string;
  operation?: RollupOperation;
};

export function isModelProperty(kind: PropertyKind): kind is ModelKind {
  return kind === 'relation' || kind === 'lookup' || kind === 'rollup';
}

export function isLookupTarget(kind: PropertyKind): boolean {
  return [
    'text',
    'number',
    'date',
    'checkbox',
    'select',
    'multi-select',
    'status',
    'email',
    'url',
    'phone',
  ].includes(kind);
}

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function isPropertyUuid(id: unknown): id is string {
  return typeof id === 'string' && id.length === 36 && uuid.test(id);
}

export function isModelSettings(
  kind: ModelKind,
  settings: ModelSettings,
): boolean {
  const prototype = Object.getPrototypeOf(settings);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const keys = Object.keys(settings);
  if (kind === 'relation')
    return (
      (settings.relationLimit === 1 ? keys.length === 3 : keys.length === 2) &&
      isPropertyUuid(settings.targetPageId) &&
      isPropertyUuid(settings.targetBlockId)
    );
  if (!isPropertyUuid(settings.relationPropertyId)) return false;
  if (kind === 'lookup')
    return keys.length === 2 && isPropertyUuid(settings.targetPropertyId);
  if (!rollupOperations.includes(settings.operation)) return false;
  return settings.operation === 'count'
    ? keys.length === 2
    : keys.length === 3 && isPropertyUuid(settings.targetPropertyId);
}

export function isRelationValue(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= 100 &&
    value.every(isPropertyUuid) &&
    new Set(value).size === value.length
  );
}
