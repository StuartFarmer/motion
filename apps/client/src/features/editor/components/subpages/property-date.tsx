import {
  Button,
  Checkbox,
  NativeSelect,
  Stack,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  acceptsDate,
  dateFromLocalInput,
  dateInputValue,
  datePresets,
  timePresets,
  type DateSettings,
} from "@docmost/editor-ext";

export function DatePropertySettings({
  settings,
  onChange,
}: {
  settings: DateSettings;
  onChange: (settings: DateSettings) => void;
}) {
  const { t } = useTranslation();
  return (
    <Stack gap="xs">
      <NativeSelect
        label={t("Date format")}
        value={
          settings.relative
            ? "relative"
            : (settings.dateFormat ?? datePresets[0].value)
        }
        data={[
          ...datePresets.map(({ label, value }) => ({
            label: t(label),
            value,
          })),
          { label: t("Relative"), value: "relative" },
        ]}
        onChange={(event) => {
          const selected = event.currentTarget.value;
          const { relative, ...rest } = settings;
          onChange(
            selected === "relative"
              ? { ...rest, relative: true }
              : { ...rest, dateFormat: selected },
          );
        }}
      />
      <NativeSelect
        label={t("Time format")}
        value={settings.timeFormat ?? timePresets[0].value}
        data={timePresets.map(({ label, value }) => ({
          label: t(label),
          value,
        }))}
        onChange={(event) =>
          onChange({ ...settings, timeFormat: event.currentTarget.value })
        }
      />
    </Stack>
  );
}

export function DatePropertyInput({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  const { t } = useTranslation();
  const [emptyWithTime, setEmptyWithTime] = useState(value.includes("T"));
  const raw = value === "invalid" ? "" : dateInputValue(value);
  const includeTime = raw ? raw.includes("T") : emptyWithTime;
  return (
    <Stack gap={4}>
      <TextInput
        autoFocus
        aria-label={label}
        type={includeTime ? "datetime-local" : "date"}
        step={includeTime ? "0.001" : undefined}
        value={raw}
        error={
          value && !acceptsDate(value)
            ? t("Enter a valid local date and time")
            : undefined
        }
        onChange={(event) => {
          const field = event.currentTarget;
          onChange(
            field.validity.badInput
              ? "invalid"
              : dateFromLocalInput(field.value, value),
          );
        }}
      />
      <Checkbox
        label={t("Include time")}
        checked={includeTime}
        onChange={(event) => {
          const checked = event.currentTarget.checked;
          setEmptyWithTime(checked);
          const day = raw.split("T")[0];
          onChange(
            checked && day ? dateFromLocalInput(day + "T00:00", value) : day,
          );
        }}
      />
      {value && (
        <Button
          type="button"
          size="compact-xs"
          variant="subtle"
          onClick={() => onChange("")}
        >
          {t("Clear date")}
        </Button>
      )}
    </Stack>
  );
}
