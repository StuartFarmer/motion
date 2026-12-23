import { NativeSelect, Select, Text, Tooltip } from "@mantine/core";
import {
  acceptsText,
  formatNumber,
  numberFormatLabels,
  type NumberSettings,
  type TextPropertyKind,
} from "@docmost/editor-ext";
import { useMemo, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import katex from "katex";
import "katex/contrib/mhchem";
import "katex/dist/katex.min.css";
import styles from "./database.module.css";

function NumberIndicator({
  mode,
  progress,
}: {
  mode: "bar" | "ring";
  progress: number;
}) {
  const filled = "currentColor";
  const track = "var(--mantine-color-default-border)";
  if (mode === "ring") {
    return (
      <span
        aria-hidden="true"
        style={{
          display: "inline-block",
          width: 18,
          height: 18,
          borderRadius: "50%",
          background: `conic-gradient(${filled} ${progress}%, ${track} 0)`,
          maskImage: "radial-gradient(transparent 46%, black 48%)",
        }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-block",
        width: 50,
        height: 5,
        borderRadius: 5,
        background: `linear-gradient(to right, ${filled} ${progress}%, ${track} 0)`,
      }}
    />
  );
}

export function NumberPropertySettings({
  settings = {},
  onChange,
}: {
  settings?: NumberSettings;
  onChange: (next: NumberSettings) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Select
        size="xs"
        label={t("Number format")}
        searchable
        allowDeselect={false}
        comboboxProps={{ withinPortal: false }}
        data={Object.entries(numberFormatLabels).map(([value, label]) => ({
          value,
          label: t(label),
        }))}
        value={settings.numberFormat ?? "number"}
        onChange={(value) => {
          if (value)
            onChange({
              ...settings,
              numberFormat: value as NumberSettings["numberFormat"],
            });
        }}
      />
      <NativeSelect
        size="xs"
        label={t("Decimal places")}
        value={String(settings.decimalPlaces ?? "")}
        data={[
          { value: "", label: t("Default") },
          "0",
          "1",
          "2",
          "3",
          "4",
          "5",
        ]}
        onChange={(event) => {
          const value = event.currentTarget.value;
          const { decimalPlaces, ...rest } = settings;
          onChange(
            value === "" ? rest : { ...rest, decimalPlaces: Number(value) },
          );
        }}
      />
      <Text size="xs" fw={500}>
        {t("Show as")}
      </Text>
      <div
        role="group"
        aria-label={t("Show as")}
        className={styles.layoutPicker}
        style={{ gridTemplateColumns: "repeat(3, 1fr)" }}
      >
        {(["number", "bar", "ring"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={(settings.showAs ?? "number") === mode}
            onClick={() => onChange({ ...settings, showAs: mode })}
          >
            <span
              aria-hidden="true"
              style={{ display: "grid", placeItems: "center", height: 20 }}
            >
              {mode === "number" ? (
                "42"
              ) : (
                <NumberIndicator mode={mode} progress={42} />
              )}
            </span>
            {t({ number: "Number", bar: "Bar", ring: "Ring" }[mode])}
          </button>
        ))}
      </div>
    </>
  );
}

export function NumberPropertyValue({
  value,
  settings,
}: {
  value: number;
  settings?: NumberSettings;
}) {
  const label = formatNumber(value, settings);
  if (!settings?.showAs || settings.showAs === "number") return <>{label}</>;
  const progress = Math.min(
    100,
    Math.max(0, settings.numberFormat === "percent" ? value * 100 : value),
  );
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <NumberIndicator mode={settings.showAs} progress={progress} />
      {label}
    </span>
  );
}

export function FormulaValue({
  value,
  editButton,
}: {
  value: string;
  editButton?: (content: ReactElement) => ReactElement;
}) {
  const { t } = useTranslation();
  const formula = useMemo(() => {
    try {
      const render = (source: string, key: number) => (
        <span
          key={key}
          dangerouslySetInnerHTML={{
            __html: katex.renderToString(source, { trust: false, maxSize: 20 }),
          }}
        />
      );
      const parts = value.split(/(?<!\\)\\\((.+?)\\\)/g);
      return (
        <span>
          {parts.length === 1
            ? render(value, 0)
            : parts.map((part, i) => (i % 2 ? render(part, i) : part))}
        </span>
      );
    } catch (error) {
      return String(error);
    }
  }, [value]);
  if (typeof formula !== "string") {
    return editButton ? editButton(formula) : formula;
  }
  const source = <span className={styles.formulaSource}>{value}</span>;
  return (
    <span className={styles.invalidFormula}>
      {editButton ? editButton(source) : source}
      <Tooltip
        label={formula}
        multiline
        maw="min(24rem, 90vw)"
        style={{ overflowWrap: "anywhere" }}
        events={{ hover: true, focus: true, touch: false }}
        withArrow
      >
        <span
          className={styles.formulaError}
          role="img"
          aria-label={t("Invalid equation")}
          tabIndex={0}
        >
          !
        </span>
      </Tooltip>
    </span>
  );
}

export function TextPropertyValue({
  kind,
  value,
  showFullUrl,
}: {
  kind: TextPropertyKind;
  value: string;
  showFullUrl?: boolean;
}) {
  if (!acceptsText(kind, value)) return <>{value}</>;
  switch (kind) {
    case "formula":
      return <FormulaValue value={value} />;
    case "url": {
      const url = new URL(value);
      return (
        <a
          href={url.href}
          title={value}
          target="_blank"
          rel="noopener noreferrer"
        >
          {showFullUrl ? value : url.host}
        </a>
      );
    }
    case "email": {
      const [local, domain] = value.split("@");
      return (
        <a href={`mailto:${encodeURIComponent(local)}@${domain}`}>{value}</a>
      );
    }
    case "phone":
      return <a href={`tel:${value.replace(/[^+\d]/g, "")}`}>{value}</a>;
    case "text":
      return <span style={{ whiteSpace: "pre-wrap" }}>{value}</span>;
  }
}
