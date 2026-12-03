import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  acceptsDate,
  choiceColor,
  dateInputValue,
  formatDate,
  formatNumber,
  hasOptions,
  isPropertyAtom,
  optionLabel,
  readDatabaseViewSettings,
  type DatabaseFilter,
  type DatabaseLayout,
  type DatabaseViewOptions,
  type DatabaseViewSettings,
  type FilterOperator,
  type PropertyValue,
  type RecordProperty,
} from "@docmost/editor-ext";
import type { IPage } from "@/features/page/types/page.types";
import type { LinkedRecords } from "./property-model";

type ViewData = {
  records: IPage[];
  columns: RecordProperty[];
  cellValue: (record: IPage, field: RecordProperty) => PropertyValue;
  people?: Record<string, string>;
  linkedRecords?: LinkedRecords;
};

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});
const empty = (value: PropertyValue) =>
  value == null || value === "" || (Array.isArray(value) && !value.length);

export function operatorsFor(field: RecordProperty): FilterOperator[] {
  if (field.kind === "relation") return ["empty", "filled"];
  let operators: FilterOperator[];
  if (isPropertyAtom(field.kind, "datetime"))
    operators = ["equals", "before", "after"];
  else if (field.kind === "number" || field.kind === "rollup")
    operators = ["equals", "less", "greater"];
  else if (isPropertyAtom(field.kind, "choice") || field.kind === "checkbox")
    operators = ["equals"];
  else operators = ["contains", "equals"];
  return [...operators, "empty", "filled"];
}

export function validFilter(
  field: RecordProperty | undefined,
  filter: DatabaseFilter | undefined,
) {
  if (
    !field ||
    !filter ||
    field.id !== filter.field ||
    !operatorsFor(field).includes(filter.operator)
  )
    return false;
  if (filter.operator === "empty" || filter.operator === "filled") return true;
  if (!filter.value.trim()) return false;
  if (isPropertyAtom(field.kind, "datetime"))
    return filter.value.length === 10 && acceptsDate(filter.value);
  if (field.kind === "number" || field.kind === "rollup")
    return Number.isFinite(Number(filter.value));
  if (hasOptions(field)) return field.options.includes(filter.value);
  if (field.kind === "checkbox")
    return ["true", "false"].includes(filter.value);
  return true;
}

function matches(
  value: PropertyValue,
  field: RecordProperty,
  { operator, value: input }: DatabaseFilter,
) {
  if (operator === "empty") return empty(value);
  if (operator === "filled") return !empty(value);
  if (empty(value)) return false;
  if (isPropertyAtom(field.kind, "datetime")) {
    const day = dateInputValue(String(value)).slice(0, 10);
    if (operator === "before") return day < input;
    if (operator === "after") return day > input;
    return day === input;
  }
  if (typeof value === "number") {
    const number = Number(input);
    if (operator === "less") return value < number;
    if (operator === "greater") return value > number;
    return value === number;
  }
  const items = Array.isArray(value) ? value : [String(value)];
  if (isPropertyAtom(field.kind, "choice")) return items.includes(input);
  const needle = input.trim().toLocaleLowerCase();
  return items.some((item) =>
    operator === "contains"
      ? item.toLocaleLowerCase().includes(needle)
      : item.toLocaleLowerCase() === needle,
  );
}

export function databaseViewRows(
  { records, columns, cellValue, people = {}, linkedRecords = {} }: ViewData,
  options: DatabaseViewOptions,
  search: string,
  t: (key: string) => string,
) {
  const primaryId = columns[0]?.id;
  const visible = columns.filter(
    (p) => p.id === primaryId || !options.hiddenFields?.includes(p.id),
  );
  const filter = columns.find((p) => p.id === options.filter?.field);
  const sort = columns.find((p) => p.id === options.sort?.field);
  const group = columns.find((p) => p.id === options.groupBy);
  const colorFields = visible.filter(
    (p): p is RecordProperty<"select" | "status"> =>
      p.kind === "select" || p.kind === "status",
  );
  const color = colorFields.find((p) => p.id === options.colorBy);
  const valueOf = (record: IPage, field: RecordProperty) =>
    field.id === primaryId ? record.title : cellValue(record, field);

  function display(field: RecordProperty, value: PropertyValue) {
    if (empty(value)) return field.id === primaryId ? t("Untitled") : "";
    const items = Array.isArray(value) ? value : [String(value)];
    if (hasOptions(field))
      return items.map((item) => optionLabel(item, field.settings)).join(", ");
    switch (field.kind) {
      case "relation":
        return items
          .flatMap((id) =>
            linkedRecords[id] ? [linkedRecords[id].title || t("Untitled")] : [],
          )
          .join(", ");
      case "person":
      case "created-by":
      case "edited-by":
        return items
          .map((id) => people[id] || t("Unavailable member"))
          .join(", ");
      case "number":
        return formatNumber(Number(value), field.settings);
      case "checkbox":
        return value ? t("Yes") : t("No");
      case "date":
      case "created-time":
      case "edited-time":
        return formatDate(String(value), field.settings);
      default:
        return items.join(", ");
    }
  }

  const needle = search.trim().toLocaleLowerCase();
  const activeFilter = validFilter(filter, options.filter);
  let rows = records;
  if (activeFilter || needle) {
    rows = rows.filter(
      (record) =>
        (!activeFilter ||
          matches(valueOf(record, filter), filter, options.filter)) &&
        (!needle ||
          visible.some((p) =>
            display(p, valueOf(record, p)).toLocaleLowerCase().includes(needle),
          )),
    );
  }
  if (sort) {
    const direction = options.sort.direction === "desc" ? -1 : 1;
    const sortKey = (value: PropertyValue) => {
      if (empty(value)) return null;
      if (typeof value === "number" || typeof value === "boolean")
        return Number(value);
      if (isPropertyAtom(sort.kind, "datetime")) {
        const iso = String(value);
        return Date.parse(iso.length === 10 ? iso + "T00:00:00" : iso);
      }
      return display(sort, value);
    };
    rows = rows
      .map((record) => ({ record, key: sortKey(valueOf(record, sort)) }))
      .sort(({ key: a }, { key: b }) => {
        if (a === null || b === null)
          return Number(a === null) - Number(b === null);
        const order =
          typeof a === "number" && typeof b === "number"
            ? a - b
            : collator.compare(String(a), String(b));
        return direction * order;
      })
      .map(({ record }) => record);
  }

  type Group = { key: string; label: string | null; records: IPage[] };
  const groups = new Map<string, Group>();
  if (group) {
    for (const record of rows) {
      const value = valueOf(record, group);
      // Group multi-value cells by their membership so each record keeps one row.
      const key = JSON.stringify(
        empty(value) ? null : Array.isArray(value) ? [...value].sort() : value,
      );
      if (!groups.has(key))
        groups.set(key, {
          key,
          label: display(group, value) || t("No value"),
          records: [],
        });
      groups.get(key).records.push(record);
    }
  }
  return {
    columns: visible,
    records: rows,
    colorFields,
    colorFor: (record: IPage) => {
      const value = color && valueOf(record, color);
      return typeof value === "string" && color.options.includes(value)
        ? choiceColor(value, color.options, color.settings)
        : undefined;
    },
    groups: group
      ? [...groups.values()]
      : [{ key: "", label: null, records: rows }],
  };
}

// A copy of the block can have a new primary field ID.
function titleField(options: DatabaseViewOptions, from: string, to: string) {
  const mapped = { ...options };
  if (options.groupBy === from) mapped.groupBy = to;
  if (options.filter?.field === from)
    mapped.filter = { ...options.filter, field: to };
  if (options.sort?.field === from)
    mapped.sort = { ...options.sort, field: to };
  return mapped;
}

export function useDatabaseView({
  layout,
  viewId,
  viewSettings,
  onSettingsChange,
  editable,
  ...data
}: ViewData & {
  layout: DatabaseLayout;
  viewId?: string;
  viewSettings?: DatabaseViewSettings | null;
  onSettingsChange: (changes: { viewSettings: DatabaseViewSettings }) => void;
  editable: boolean;
}) {
  const { t } = useTranslation();
  const [queries, setQueries] = useState<Record<string, string>>({});
  const [localViews, setLocalViews] = useState<
    Record<string, DatabaseViewOptions>
  >({});
  const key = JSON.stringify([viewId, layout]);
  const saved = readDatabaseViewSettings(viewSettings);
  const primaryId = data.columns[0].id;
  const options = titleField(
    (!editable && localViews[key]) || saved[layout] || {},
    "title",
    primaryId,
  );
  const search = queries[key] ?? "";
  function change(patch: Partial<DatabaseViewOptions>) {
    const next = titleField({ ...options, ...patch }, primaryId, "title");
    if (editable)
      onSettingsChange({
        viewSettings: readDatabaseViewSettings({ ...saved, [layout]: next }),
      });
    else setLocalViews((views) => ({ ...views, [key]: next }));
  }
  const rows = databaseViewRows(data, options, search, t);
  return {
    ...rows,
    tools: {
      layout,
      columns: data.columns,
      colorFields: rows.colorFields,
      people: data.people,
      search,
      setSearch: (value: string) =>
        setQueries((current) => ({ ...current, [key]: value })),
      options,
      change,
    },
  };
}
