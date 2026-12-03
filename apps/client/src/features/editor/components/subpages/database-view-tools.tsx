import {
  Button,
  Checkbox,
  Group,
  NativeSelect,
  Popover,
  Stack,
  TextInput,
} from "@mantine/core";
import {
  IconArrowsSort,
  IconColumns3,
  IconFilter,
  IconLayersIntersect,
  IconPalette,
  IconSearch,
} from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  hasOptions,
  isPropertyAtom,
  optionLabel,
  type DatabaseFilter,
  type FilterOperator,
  type RecordProperty,
} from "@docmost/editor-ext";
import { operatorsFor, useDatabaseView, validFilter } from "./database-view";
import styles from "./database-view-tools.module.css";

export { useDatabaseView };
type Tools = ReturnType<typeof useDatabaseView>["tools"];
const operatorLabels: Record<FilterOperator, string> = {
  contains: "Contains",
  equals: "Is",
  less: "Less than",
  greater: "Greater than",
  before: "Before",
  after: "After",
  empty: "Is empty",
  filled: "Is not empty",
};

function firstFilter(field: RecordProperty): DatabaseFilter {
  return { field: field.id, operator: operatorsFor(field)[0], value: "" };
}

function FilterForm({
  columns,
  options,
  people = {},
  change,
  close,
}: Pick<Tools, "columns" | "options" | "people" | "change"> & {
  close: () => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(() => {
    const saved = columns.find((p) => p.id === options.filter?.field);
    return validFilter(saved, options.filter)
      ? options.filter
      : firstFilter(columns[0]);
  });
  const field = columns.find((p) => p.id === draft.field) ?? columns[0];
  const needsValue = draft.operator !== "empty" && draft.operator !== "filled";
  let choices: { value: string; label: string }[] | undefined;
  if (hasOptions(field))
    choices = field.options.map((value) => ({
      value,
      label: optionLabel(value, field.settings),
    }));
  else if (field.kind === "checkbox")
    choices = [
      { value: "true", label: t("Yes") },
      { value: "false", label: t("No") },
    ];
  else if (isPropertyAtom(field.kind, "choice"))
    choices = Object.entries(people).map(([value, label]) => ({
      value,
      label,
    }));
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (validFilter(field, draft)) {
          change({
            filter: { ...draft, value: needsValue ? draft.value : "" },
          });
          close();
        }
      }}
    >
      <Stack gap="xs">
        <NativeSelect
          size="xs"
          label={t("Filter field")}
          value={field.id}
          data={columns.map((p) => ({ value: p.id, label: p.name }))}
          onChange={(event) =>
            setDraft(
              firstFilter(
                columns.find((p) => p.id === event.currentTarget.value),
              ),
            )
          }
        />
        <NativeSelect
          size="xs"
          label={t("Condition")}
          value={draft.operator}
          data={operatorsFor(field).map((value) => ({
            value,
            label: t(operatorLabels[value]),
          }))}
          onChange={(event) =>
            setDraft({
              ...draft,
              operator: event.currentTarget.value as FilterOperator,
            })
          }
        />
        {needsValue &&
          (choices ? (
            <NativeSelect
              size="xs"
              label={t("Value")}
              value={draft.value}
              data={[
                { value: "", label: t("Select a value"), disabled: true },
                ...choices,
              ]}
              onChange={(event) =>
                setDraft({ ...draft, value: event.currentTarget.value })
              }
            />
          ) : (
            <TextInput
              size="xs"
              label={t("Value")}
              value={draft.value}
              step="any"
              type={
                isPropertyAtom(field.kind, "datetime")
                  ? "date"
                  : field.kind === "number" || field.kind === "rollup"
                    ? "number"
                    : "text"
              }
              onChange={(event) =>
                setDraft({ ...draft, value: event.currentTarget.value })
              }
            />
          ))}
        <Group justify="flex-end" gap="xs">
          {options.filter && (
            <Button
              size="compact-xs"
              variant="subtle"
              type="button"
              onClick={() => {
                change({ filter: undefined });
                close();
              }}
            >
              {t("Clear filter")}
            </Button>
          )}
          <Button
            size="compact-xs"
            type="submit"
            disabled={!validFilter(field, draft)}
          >
            {t("Apply")}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

export function ViewSearch({
  search,
  setSearch,
}: Pick<Tools, "search" | "setSearch">) {
  const { t } = useTranslation();
  return (
    <label className={styles.search}>
      <IconSearch size={15} aria-hidden />
      <input
        aria-label={t("Search in view")}
        type="search"
        placeholder={t("Search in view")}
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && search) {
            event.preventDefault();
            event.stopPropagation();
            setSearch("");
          }
        }}
      />
    </label>
  );
}

export function DatabaseViewTools({
  layout,
  showSearch = true,
  columns,
  search,
  setSearch,
  options,
  change,
  colorFields,
  ...labels
}: Tools & { showSearch?: boolean }) {
  const { t } = useTranslation();
  const [opened, setOpened] = useState<string | null>(null);
  const fields = columns.map((field) => ({
    value: field.id,
    label: field.name,
  }));
  const withNone = [{ value: "", label: t("None") }, ...fields];
  const sort = columns.find((p) => p.id === options.sort?.field);
  const group = columns.find((p) => p.id === options.groupBy);
  const filter = columns.find((p) => p.id === options.filter?.field);
  const hidden = options.hiddenFields ?? [];
  const color = colorFields.find((p) => p.id === options.colorBy);
  function tool(
    name: string,
    icon: ReactNode,
    active: boolean,
    content: ReactNode,
  ) {
    return (
      <Popover
        opened={opened === name}
        onChange={(isOpen) => setOpened(isOpen ? name : null)}
        position="bottom-start"
        width={240}
        shadow="md"
        trapFocus
        returnFocus
      >
        <Popover.Target>
          <button
            type="button"
            className={styles.tool}
            data-active={active || undefined}
            aria-expanded={opened === name}
            onClick={() => setOpened(opened === name ? null : name)}
          >
            {icon}
            {t(name)}
          </button>
        </Popover.Target>
        <Popover.Dropdown className={styles.panel} aria-label={t(name)}>
          {content}
        </Popover.Dropdown>
      </Popover>
    );
  }
  return (
    <div role="group" aria-label={t("View tools")} className={styles.tools}>
      {tool(
        "Fields",
        <IconColumns3 size={15} aria-hidden />,
        columns.slice(1).some((p) => hidden.includes(p.id)),
        <Stack gap="xs">
          {columns.map((p, index) => (
            <Checkbox
              key={p.id}
              size="xs"
              label={p.name}
              checked={!index || !hidden.includes(p.id)}
              disabled={!index}
              onChange={(event) =>
                change({
                  hiddenFields: event.currentTarget.checked
                    ? hidden.filter((id) => id !== p.id)
                    : [...hidden, p.id],
                })
              }
            />
          ))}
        </Stack>,
      )}
      {tool(
        "Filter",
        <IconFilter size={15} aria-hidden />,
        validFilter(filter, options.filter),
        <FilterForm
          columns={columns}
          options={options}
          change={change}
          {...labels}
          close={() => setOpened(null)}
        />,
      )}
      {layout === "table" &&
        tool(
          "Group",
          <IconLayersIntersect size={15} aria-hidden />,
          !!group,
          <NativeSelect
            size="xs"
            label={t("Group by")}
            value={group?.id ?? ""}
            data={withNone}
            onChange={(event) =>
              change({ groupBy: event.currentTarget.value || undefined })
            }
          />,
        )}
      {tool(
        "Sort",
        <IconArrowsSort size={15} aria-hidden />,
        !!sort,
        <Stack gap="xs">
          <NativeSelect
            size="xs"
            label={t("Sort by")}
            data={withNone}
            value={sort?.id ?? ""}
            onChange={(event) => {
              const field = event.currentTarget.value;
              change({
                sort: field
                  ? { field, direction: options.sort?.direction ?? "asc" }
                  : undefined,
              });
            }}
          />
          {sort && (
            <NativeSelect
              size="xs"
              label={t("Direction")}
              value={options.sort.direction}
              data={[
                { value: "asc", label: t("Ascending") },
                { value: "desc", label: t("Descending") },
              ]}
              onChange={(event) =>
                change({
                  sort: {
                    field: sort.id,
                    direction: event.currentTarget.value as "asc" | "desc",
                  },
                })
              }
            />
          )}
        </Stack>,
      )}
      {tool(
        "Color",
        <IconPalette size={15} aria-hidden />,
        !!color,
        <NativeSelect
          size="xs"
          label={t("Color by")}
          disabled={!colorFields.length}
          value={color?.id ?? ""}
          data={[
            {
              value: "",
              label: t(
                colorFields.length
                  ? "None"
                  : "No visible select or status fields",
              ),
            },
            ...colorFields.map((p) => ({ value: p.id, label: p.name })),
          ]}
          onChange={(event) =>
            change({ colorBy: event.currentTarget.value || undefined })
          }
        />,
      )}
      {showSearch && <ViewSearch search={search} setSearch={setSearch} />}
    </div>
  );
}
