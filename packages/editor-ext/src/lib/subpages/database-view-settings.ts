export type DatabaseLayout = 'table' | 'board';
export const filterOperators = [
  'contains',
  'equals',
  'before',
  'after',
  'less',
  'greater',
  'empty',
  'filled',
] as const;
export type FilterOperator = (typeof filterOperators)[number];
export type DatabaseFilter = {
  field: string;
  operator: FilterOperator;
  value: string;
};
export type DatabaseViewOptions = {
  hiddenFields?: string[];
  filter?: DatabaseFilter;
  sort?: { field: string; direction: 'asc' | 'desc' };
  groupBy?: string;
  colorBy?: string;
  summary?: { field: string; operation: 'sum' | 'average' };
};
export type DatabaseViewSettings = Partial<
  Record<DatabaseLayout, DatabaseViewOptions>
>;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Documents arrive as editor JSON as well as pasted HTML.
export function readDatabaseViewSettings(value: unknown): DatabaseViewSettings {
  const views: DatabaseViewSettings = {};
  if (!isObject(value)) return views;
  for (const layout of ['table', 'board'] as const) {
    const view = value[layout];
    if (!isObject(view)) continue;
    const options: DatabaseViewOptions = {};
    if (Array.isArray(view.hiddenFields)) {
      const fields = view.hiddenFields.filter(
        (id): id is string => typeof id === 'string',
      );
      if (fields.length) options.hiddenFields = fields;
    }
    if (
      layout === 'table' &&
      typeof view.groupBy === 'string' &&
      view.groupBy
    ) {
      options.groupBy = view.groupBy;
    }
    if (typeof view.colorBy === 'string' && view.colorBy)
      options.colorBy = view.colorBy;
    const { sort, filter, summary } = view;
    if (
      layout === 'board' &&
      isObject(summary) &&
      typeof summary.field === 'string' &&
      (summary.operation === 'sum' || summary.operation === 'average')
    ) {
      options.summary = { field: summary.field, operation: summary.operation };
    }
    if (
      isObject(sort) &&
      typeof sort.field === 'string' &&
      (sort.direction === 'asc' || sort.direction === 'desc')
    ) {
      options.sort = { field: sort.field, direction: sort.direction };
    }
    if (
      isObject(filter) &&
      typeof filter.field === 'string' &&
      typeof filter.value === 'string' &&
      filterOperators.some((operator) => operator === filter.operator)
    ) {
      options.filter = {
        field: filter.field,
        value: filter.value,
        operator: filter.operator as FilterOperator,
      };
    }
    if (Object.keys(options).length) views[layout] = options;
  }
  return views;
}
