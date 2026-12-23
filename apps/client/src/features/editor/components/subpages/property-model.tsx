import { Checkbox, MultiSelect, NativeSelect, Select } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  isLookupTarget,
  rollupOperations,
  type ModelKind,
  type ModelSettings,
  type RecordProperty,
  type RollupOperation,
} from "@docmost/editor-ext";
import api from "@/lib/api-client";
import { buildPageUrl } from "@/features/page/page.utils";
import styles from "./database.module.css";

type TableRef = { pageId: string; blockId: string };
type ModelTable = TableRef & { label: string };
type ModelRecord = {
  id: string;
  title: string;
  slugId: string;
  spaceSlug: string;
};
export type LinkedRecords = Record<string, ModelRecord>;
const operationLabels = {
  count: "Count",
  sum: "Sum",
  average: "Average",
  min: "Minimum",
  max: "Maximum",
} satisfies Record<RollupOperation, string>;

export function ModelPropertySettings({
  pageId,
  blockId,
  kind,
  settings,
  properties,
  onChange,
}: TableRef & {
  kind: ModelKind;
  settings: ModelSettings;
  properties: RecordProperty[];
  onChange: (settings: ModelSettings) => void;
}) {
  const { t } = useTranslation();
  const relations = properties.filter(
    (p): p is RecordProperty<"relation"> =>
      p.kind === "relation" && !!p.settings?.targetBlockId,
  );
  const target = relations.find(
    (p) => p.id === settings.relationPropertyId,
  )?.settings;
  const operation = settings.operation ?? "count";
  const needsField =
    kind === "lookup" || (kind === "rollup" && operation !== "count");
  const tables = useQuery({
    queryKey: ["team-database-model-tables", pageId, blockId],
    queryFn: async () =>
      (
        await api.post<{ tables: ModelTable[] }>(
          "/team-databases/model-tables",
          { pageId, blockId },
        )
      ).data.tables,
    enabled: kind === "relation",
  });
  const fields = useQuery({
    queryKey: [
      "team-database-model-fields",
      pageId,
      blockId,
      target?.targetPageId,
      target?.targetBlockId,
    ],
    queryFn: async () =>
      (
        await api.post<{
          properties: Pick<RecordProperty, "id" | "name" | "kind">[];
        }>("/team-databases/model-fields", {
          pageId,
          blockId,
          targetPageId: target.targetPageId,
          targetBlockId: target.targetBlockId,
        })
      ).data.properties,
    enabled: needsField && !!target,
  });
  if (kind === "relation")
    return (
      <>
        <NativeSelect
          size="xs"
          label={t("Target table")}
          required
          value={
            settings.targetBlockId
              ? settings.targetPageId + "/" + settings.targetBlockId
              : ""
          }
          error={tables.isError && t("Could not load tables")}
          onChange={(event) => {
            const [targetPageId, targetBlockId] =
              event.currentTarget.value.split("/");
            onChange({ ...settings, targetPageId, targetBlockId });
          }}
        >
          <option value="" disabled>
            {t(tables.isPending ? "Loading…" : "Select a table")}
          </option>
          {tables.data?.map((table) => {
            const value = table.pageId + "/" + table.blockId;
            return (
              <option key={value} value={value}>
                {table.label}
              </option>
            );
          })}
        </NativeSelect>
        <Checkbox
          label={t("Allow multiple records")}
          checked={settings.relationLimit !== 1}
          onChange={(event) => {
            const { relationLimit, ...target } = settings;
            onChange(
              event.currentTarget.checked
                ? target
                : { ...target, relationLimit: 1 },
            );
          }}
        />
      </>
    );
  const availableFields = fields.data?.filter((p) =>
    kind === "lookup" ? isLookupTarget(p.kind) : p.kind === "number",
  );
  return (
    <>
      <NativeSelect
        size="xs"
        label={t("Relation property")}
        required
        value={settings.relationPropertyId ?? ""}
        onChange={(event) =>
          onChange({
            relationPropertyId: event.currentTarget.value,
            ...(kind === "rollup" && { operation }),
          })
        }
      >
        <option value="" disabled>
          {t(
            relations.length
              ? "Select a property"
              : "Add a relation property first",
          )}
        </option>
        {relations.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </NativeSelect>
      {kind === "rollup" && (
        <NativeSelect
          size="xs"
          label={t("Calculation")}
          value={operation}
          data={rollupOperations.map((value) => ({
            value,
            label: t(operationLabels[value]),
          }))}
          onChange={(event) => {
            const next = event.currentTarget.value as RollupOperation;
            onChange({
              relationPropertyId: settings.relationPropertyId,
              operation: next,
              ...(next !== "count" &&
                settings.targetPropertyId && {
                  targetPropertyId: settings.targetPropertyId,
                }),
            });
          }}
        />
      )}
      {target && needsField && (
        <NativeSelect
          size="xs"
          label={t("Target property")}
          required
          value={settings.targetPropertyId ?? ""}
          error={fields.isError && t("Could not load properties")}
          onChange={(event) =>
            onChange({
              ...settings,
              targetPropertyId: event.currentTarget.value,
            })
          }
        >
          <option value="" disabled>
            {t(
              fields.isPending
                ? "Loading…"
                : availableFields?.length
                  ? "Select a property"
                  : "No matching properties",
            )}
          </option>
          {availableFields?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </NativeSelect>
      )}
    </>
  );
}

export function RelationValue({
  ids,
  linkedRecords,
}: {
  ids: string[];
  linkedRecords: LinkedRecords;
}) {
  const { t } = useTranslation();
  const records = ids.map((id) => linkedRecords[id]).filter(Boolean);
  if (!records.length) return <>—</>;
  return (
    <span className={styles.relationLinks}>
      {records.map((record) => (
        <Link
          key={record.id}
          draggable={false}
          to={buildPageUrl(record.spaceSlug, record.slugId, record.title)}
        >
          {record.title || t("Untitled")}
        </Link>
      ))}
    </span>
  );
}

export function RelationInput({
  pageId,
  blockId,
  settings,
  ids,
  linkedRecords,
  label,
  onChange,
}: TableRef & {
  settings: ModelSettings;
  ids: string[];
  linkedRecords: LinkedRecords;
  label: string;
  onChange: (ids: string[]) => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [debounced] = useDebouncedValue(search.trim(), 250);
  const { targetPageId, targetBlockId } = settings;
  const records = useQuery({
    queryKey: [
      "team-database-model-records",
      pageId,
      blockId,
      targetPageId,
      targetBlockId,
      debounced,
    ],
    queryFn: async () =>
      (
        await api.post<{ records: ModelRecord[] }>(
          "/team-databases/model-records",
          { pageId, blockId, targetPageId, targetBlockId, search: debounced },
        )
      ).data.records,
  });
  const options = new Map((records.data ?? []).map((r) => [r.id, r.title]));
  for (const id of ids) {
    if (linkedRecords[id] && !options.has(id))
      options.set(id, linkedRecords[id].title);
  }
  const props = {
    "aria-label": label,
    autoFocus: true,
    searchable: true,
    clearable: true,
    maxLength: 200,
    loading: records.isFetching,
    onSearchChange: setSearch,
    placeholder: t("Search records"),
    nothingFoundMessage: t(records.isPending ? "Loading…" : "No matching rows"),
    error: records.isError && t("Failed to load rows"),
    data: [...options].map(([value, name]) => ({
      value,
      label: name || t("Untitled"),
    })),
    comboboxProps: { withinPortal: false },
  };
  return settings.relationLimit === 1 ? (
    <Select
      {...props}
      value={ids[0] ?? null}
      onChange={(id) => onChange(id ? [id] : [])}
    />
  ) : (
    <MultiSelect
      {...props}
      maxValues={100}
      hidePickedOptions
      value={ids}
      onChange={onChange}
    />
  );
}
