import { NativeSelect, Popover, Stack, Text } from "@mantine/core";
import { IconSum } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import {
  formatNumber,
  type DatabaseViewOptions,
  type PropertyValue,
  type RecordProperty,
} from "@docmost/editor-ext";
import tools from "./database-view-tools.module.css";
import board from "./database-board.module.css";

export type BoardSummary = NonNullable<DatabaseViewOptions["summary"]>;
type NumericProperty = RecordProperty<"number" | "rollup">;

export function isNumericProperty(p: RecordProperty): p is NumericProperty {
  return p.kind === "number" || p.kind === "rollup";
}

export function BoardSummaryControl({
  properties,
  summary,
  onSummaryChange,
}: {
  properties: RecordProperty[];
  summary?: BoardSummary;
  onSummaryChange: (summary: BoardSummary | undefined) => void;
}) {
  const { t } = useTranslation();
  const fields = properties.filter(isNumericProperty);
  const field = fields.find((p) => p.id === summary?.field);
  return (
    <Popover
      position="bottom-start"
      width={220}
      shadow="md"
      trapFocus
      returnFocus
    >
      <Popover.Target>
        <button
          type="button"
          className={tools.tool}
          data-active={!!field || undefined}
        >
          <IconSum size={15} aria-hidden />
          {t("Summarize")}
        </button>
      </Popover.Target>
      <Popover.Dropdown className={tools.panel} aria-label={t("Summarize")}>
        {fields.length ? (
          <Stack gap="xs">
            <NativeSelect
              size="xs"
              label={t("Summary field")}
              value={field?.id ?? ""}
              data={[
                { value: "", label: t("None") },
                ...fields.map((p) => ({ value: p.id, label: p.name })),
              ]}
              onChange={(event) => {
                const field = event.currentTarget.value;
                onSummaryChange(
                  field
                    ? { field, operation: summary?.operation ?? "sum" }
                    : undefined,
                );
              }}
            />
            {field && (
              <NativeSelect
                size="xs"
                label={t("Calculation")}
                value={summary.operation}
                data={[
                  { value: "sum", label: t("Sum") },
                  { value: "average", label: t("Average") },
                ]}
                onChange={(event) =>
                  onSummaryChange({
                    field: field.id,
                    operation:
                      event.currentTarget.value === "average"
                        ? "average"
                        : "sum",
                  })
                }
              />
            )}
          </Stack>
        ) : (
          <Text size="xs">
            {t("Show a number or rollup field to summarize this view.")}
          </Text>
        )}
      </Popover.Dropdown>
    </Popover>
  );
}

export function LaneSummary({
  field,
  operation,
  values,
}: {
  field: NumericProperty;
  operation: BoardSummary["operation"];
  values: PropertyValue[];
}) {
  const { t } = useTranslation();
  let total = 0;
  let count = 0;
  for (const value of values) {
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    total += value;
    count++;
  }
  return (
    <div className={board.summary}>
      <span>
        {t(operation === "sum" ? "Sum of {{field}}" : "Average of {{field}}", {
          field: field.name,
        })}
      </span>
      <strong>
        {count
          ? formatNumber(
              operation === "sum" ? total : total / count,
              field.kind === "number" ? field.settings : undefined,
            )
          : "—"}
      </strong>
    </div>
  );
}
