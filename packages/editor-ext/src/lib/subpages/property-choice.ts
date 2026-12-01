export type ChoiceKind = 'select' | 'multi-select' | 'status' | 'person';
export const choiceColors = [
  'default',
  'gray',
  'brown',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
  'pink',
  'red',
] as const;
export type ChoiceColor = (typeof choiceColors)[number];
export const statusGroups = ['To-do', 'In progress', 'Complete'] as const;
export type StatusGroup = (typeof statusGroups)[number];
export type ChoiceOptionMeta = {
  label?: string;
  color?: ChoiceColor;
  group?: StatusGroup;
};
export type ChoiceSettings = {
  optionMeta?: Array<ChoiceOptionMeta & { key: string }>;
  defaultStatus?: string;
  personDefault?: 'creator';
  personLimit?: 1;
};

export const defaultStatusOptions = ['Not started', 'In progress', 'Done'];
export const defaultStatusSettings: ChoiceSettings = {
  defaultStatus: 'Not started',
  optionMeta: [
    { key: 'Not started', group: 'To-do', color: 'gray' },
    { key: 'In progress', group: 'In progress', color: 'blue' },
    { key: 'Done', group: 'Complete', color: 'green' },
  ],
};

export function optionMetadata(
  key: string,
  settings: ChoiceSettings = {},
): ChoiceOptionMeta {
  return settings.optionMeta?.find((option) => option.key === key) ?? {};
}

export function optionLabel(
  key: string,
  settings: ChoiceSettings = {},
): string {
  return optionMetadata(key, settings).label ?? key;
}

const legacyColors: ChoiceColor[] = [
  'red',
  'blue',
  'green',
  'yellow',
  'purple',
];

export function choiceColor(
  key: string,
  options: string[],
  settings: ChoiceSettings = {},
): ChoiceColor {
  return (
    optionMetadata(key, settings).color ??
    legacyColors[options.indexOf(key) % legacyColors.length] ??
    'default'
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    (Object.getPrototypeOf(value) === null ||
      Object.getPrototypeOf(value) === Object.prototype)
  );
}

export function validChoiceName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 80 &&
    value.trim() === value &&
    !/[\0\uD800-\uDFFF]/u.test(value)
  );
}

export function validatesChoiceSettings(
  kind: string,
  options: string[],
  settings: unknown,
): settings is ChoiceSettings {
  if (!record(settings)) return false;
  if (kind === 'person') {
    return (
      options.length === 0 &&
      Object.entries(settings).every(
        ([field, value]) =>
          (field === 'personLimit' && value === 1) ||
          (field === 'personDefault' && value === 'creator'),
      )
    );
  }
  if (kind !== 'select' && kind !== 'multi-select' && kind !== 'status')
    return false;
  if (
    options.length > 100 ||
    !options.every(validChoiceName) ||
    new Set(options).size !== options.length
  )
    return false;
  if (
    !Object.keys(settings).every(
      (key) =>
        key === 'optionMeta' || (kind === 'status' && key === 'defaultStatus'),
    )
  )
    return false;
  if (
    'defaultStatus' in settings &&
    !options.includes(settings.defaultStatus as string)
  )
    return false;
  if (!('optionMeta' in settings)) return true;
  if (
    !Array.isArray(settings.optionMeta) ||
    settings.optionMeta.length > options.length
  )
    return false;
  const seen = new Set<string>();
  const names = new Map(options.map((key) => [key, key]));
  for (const meta of settings.optionMeta) {
    if (
      !record(meta) ||
      typeof meta.key !== 'string' ||
      !names.has(meta.key) ||
      seen.has(meta.key)
    )
      return false;
    seen.add(meta.key);
    for (const [field, value] of Object.entries(meta)) {
      if (field === 'key') continue;
      if (field === 'label' && validChoiceName(value))
        names.set(meta.key, value);
      else if (field === 'color' && choiceColors.includes(value as ChoiceColor))
        continue;
      else if (
        field === 'group' &&
        kind === 'status' &&
        statusGroups.includes(value as StatusGroup)
      )
        continue;
      else return false;
    }
  }
  return new Set(names.values()).size === names.size;
}

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function acceptsChoice(
  kind: string,
  options: string[],
  settings: ChoiceSettings,
  value: unknown,
): boolean {
  if (value === null)
    return (
      kind === 'select' ||
      kind === 'multi-select' ||
      kind === 'status' ||
      kind === 'person'
    );
  if (kind === 'select' || kind === 'status')
    return typeof value === 'string' && options.includes(value);
  if (!Array.isArray(value) || new Set(value).size !== value.length)
    return false;
  if (kind === 'multi-select')
    return value.every((key) => options.includes(key));
  return (
    kind === 'person' &&
    (settings?.personLimit !== 1 || value.length <= 1) &&
    value.every(
      (id) => typeof id === 'string' && id.length === 36 && uuid.test(id),
    )
  );
}
