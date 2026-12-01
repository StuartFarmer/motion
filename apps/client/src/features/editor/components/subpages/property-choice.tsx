import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActionIcon,
  Button,
  Group,
  MultiSelect,
  NativeSelect,
  Select,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import {
  IconArrowDown,
  IconArrowUp,
  IconChevronRight,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import {
  choiceColor,
  choiceColors,
  optionLabel,
  optionMetadata,
  statusGroups,
  validChoiceName,
  type ChoiceColor,
  type ChoiceKind,
  type ChoiceOptionMeta,
  type ChoiceSettings,
  type PropertyValue,
  type StatusGroup,
} from "@docmost/editor-ext";
import { CustomAvatar } from "@/components/ui/custom-avatar";
import { useSearchSuggestionsQuery } from "@/features/search/queries/search-query";
import styles from "./property-choice.module.css";

type Definition = {
  kind: ChoiceKind;
  options: string[];
  settings?: ChoiceSettings;
};
type ValueProps = Definition & {
  value: PropertyValue;
  people?: Record<string, string>;
};
type InputProps = ValueProps & {
  label: string;
  onChange: (value: PropertyValue) => void;
};

function OptionTag({
  option,
  kind,
  options,
  settings,
}: Definition & { option: string }) {
  return (
    <span
      className={styles.tag}
      data-color={choiceColor(option, options, settings)}
      data-status={kind === "status" || undefined}
    >
      {optionLabel(option, settings)}
    </span>
  );
}

export function ChoicePropertyValue({
  value,
  people = {},
  ...definition
}: ValueProps) {
  const { t } = useTranslation();
  const keys = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? [value]
      : [];
  if (!keys.length) return <>—</>;
  return (
    <span className={styles.values}>
      {keys.map((key) => {
        if (definition.kind !== "person")
          return <OptionTag key={key} option={key} {...definition} />;
        const name =
          typeof people[key] === "string" && people[key]
            ? people[key]
            : t("Unavailable member");
        return (
          <span key={key} className={styles.person}>
            <CustomAvatar component="span" size={17} name={name} />
            {name}
          </span>
        );
      })}
    </span>
  );
}

export function ChoicePropertySettings({
  kind,
  options,
  settings = {},
  onChange,
}: Definition & {
  onChange: (options: string[], settings: ChoiceSettings) => void;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  if (kind === "person")
    return (
      <Stack gap="xs">
        <NativeSelect
          label={t("Limit")}
          data={[
            { value: "", label: t("No limit") },
            { value: "1", label: t("1 person") },
          ]}
          value={settings.personLimit ?? ""}
          onChange={(event) => {
            const next = { ...settings };
            if (event.currentTarget.value) next.personLimit = 1;
            else delete next.personLimit;
            onChange(options, next);
          }}
        />
        <NativeSelect
          label={t("Default")}
          data={[
            { value: "", label: t("No default") },
            { value: "creator", label: t("Created by") },
          ]}
          value={settings.personDefault ?? ""}
          onChange={(event) => {
            const next = { ...settings };
            if (event.currentTarget.value) next.personDefault = "creator";
            else delete next.personDefault;
            onChange(options, next);
          }}
        />
      </Stack>
    );

  const name = newName.trim();
  const duplicate =
    !!name && options.some((key) => optionLabel(key, settings) === name);
  const canAdd = validChoiceName(name) && !duplicate && options.length < 100;
  function add() {
    if (!canAdd) return;
    const key = options.includes(name) ? crypto.randomUUID() : name;
    const color = choiceColor(key, [...options, key], settings);
    onChange([...options, key], {
      ...settings,
      optionMeta: [...(settings.optionMeta ?? []), { key, label: name, color }],
    });
    setNewName("");
  }
  function update(key: string, meta: ChoiceOptionMeta) {
    onChange(options, {
      ...settings,
      optionMeta: [
        ...(settings.optionMeta ?? []).filter((option) => option.key !== key),
        { key, ...optionMetadata(key, settings), ...meta },
      ],
    });
  }
  function changeOrder(nextOptions: string[]) {
    // Preserve each legacy option's original color when its position changes.
    const next: ChoiceSettings = {
      ...settings,
      optionMeta: nextOptions.map((key) => ({
        key,
        ...optionMetadata(key, settings),
        color: choiceColor(key, options, settings),
      })),
    };
    if (next.defaultStatus && !nextOptions.includes(next.defaultStatus))
      delete next.defaultStatus;
    onChange(nextOptions, next);
  }
  function remove(key: string) {
    changeOrder(options.filter((option) => option !== key));
    setEditing(null);
  }
  function swap(a: string, b: string) {
    changeOrder(options.map((key) => (key === a ? b : key === b ? a : key)));
  }
  const groups = kind === "status" ? statusGroups : [null];
  return (
    <Stack gap="xs">
      {kind === "status" && (
        <NativeSelect
          label={t("Default status")}
          data={[
            { value: "", label: t("No default") },
            ...options.map((key) => ({
              value: key,
              label: optionLabel(key, settings),
            })),
          ]}
          value={settings.defaultStatus ?? ""}
          onChange={(event) => {
            const next = { ...settings };
            if (event.currentTarget.value)
              next.defaultStatus = event.currentTarget.value;
            else delete next.defaultStatus;
            onChange(options, next);
          }}
        />
      )}
      <div className={styles.options}>
        {groups.map((group) => {
          const items = group
            ? options.filter(
                (key) =>
                  (optionMetadata(key, settings).group ?? "To-do") === group,
              )
            : options;
          return (
            <div key={group ?? "options"}>
              <Text size="xs" fw={600} c="dimmed" mb={2}>
                {t(group ?? "Options")}
              </Text>
              {items.map((key, i) => {
                const label = optionLabel(key, settings);
                return (
                  <div key={key}>
                    <Group gap={2} wrap="nowrap">
                      <UnstyledButton
                        type="button"
                        className={styles.editOption}
                        aria-label={t("Edit {{name}}", { name: label })}
                        aria-expanded={editing === key}
                        onClick={() => setEditing(editing === key ? null : key)}
                      >
                        <OptionTag
                          kind={kind}
                          options={options}
                          settings={settings}
                          option={key}
                        />
                        <IconChevronRight size={14} aria-hidden="true" />
                      </UnstyledButton>
                      <ActionIcon
                        type="button"
                        variant="subtle"
                        size="sm"
                        aria-label={t("Move {{name}} up", { name: label })}
                        disabled={!i}
                        onClick={() => swap(key, items[i - 1])}
                      >
                        <IconArrowUp size={14} />
                      </ActionIcon>
                      <ActionIcon
                        type="button"
                        variant="subtle"
                        size="sm"
                        aria-label={t("Move {{name}} down", { name: label })}
                        disabled={i === items.length - 1}
                        onClick={() => swap(key, items[i + 1])}
                      >
                        <IconArrowDown size={14} />
                      </ActionIcon>
                    </Group>
                    {editing === key && (
                      <Stack gap={4} p={4}>
                        <TextInput
                          size="xs"
                          label={t("Option name")}
                          required
                          maxLength={80}
                          value={label}
                          error={
                            options.some(
                              (id) =>
                                id !== key &&
                                optionLabel(id, settings) === label.trim(),
                            )
                              ? t("This option already exists")
                              : undefined
                          }
                          onBlur={() => {
                            if (label !== label.trim())
                              update(key, { label: label.trim() });
                          }}
                          onChange={(event) =>
                            update(key, { label: event.currentTarget.value })
                          }
                        />
                        <NativeSelect
                          size="xs"
                          label={t("Color")}
                          data={choiceColors.map((value) => ({
                            value,
                            label: t(value[0].toUpperCase() + value.slice(1)),
                          }))}
                          value={choiceColor(key, options, settings)}
                          onChange={(event) =>
                            update(key, {
                              color: event.currentTarget.value as ChoiceColor,
                            })
                          }
                        />
                        {group && (
                          <NativeSelect
                            size="xs"
                            label={t("Group")}
                            data={statusGroups.map((value) => ({
                              value,
                              label: t(value),
                            }))}
                            value={group}
                            onChange={(event) =>
                              update(key, {
                                group: event.currentTarget.value as StatusGroup,
                              })
                            }
                          />
                        )}
                        <Button
                          type="button"
                          size="compact-xs"
                          variant="subtle"
                          color="red"
                          leftSection={<IconTrash size={14} />}
                          onClick={() => remove(key)}
                        >
                          {t("Delete option")}
                        </Button>
                      </Stack>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <Group gap={4} wrap="nowrap" align="flex-end">
        <TextInput
          flex={1}
          size="xs"
          label={t("New option")}
          placeholder={t("Type a new option…")}
          maxLength={80}
          value={newName}
          error={duplicate ? t("This option already exists") : undefined}
          onChange={(event) => setNewName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              add();
            }
          }}
        />
        <ActionIcon
          type="button"
          variant="light"
          aria-label={t("Add option")}
          disabled={!canAdd}
          onClick={add}
        >
          <IconPlus size={16} />
        </ActionIcon>
      </Group>
    </Stack>
  );
}

function PersonInput({
  value,
  label,
  onChange,
  settings = {},
  people = {},
}: InputProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [selectedNames, setSelectedNames] = useState(new Map<string, string>());
  const [debounced] = useDebouncedValue(query, 250);
  const { data, isError } = useSearchSuggestionsQuery({
    query: debounced,
    includeUsers: true,
    preload: true,
    limit: 25,
  });
  const ids = Array.isArray(value) ? value : [];
  const users = new Map((data?.users ?? []).map((user) => [user.id, user]));
  const names = new Map(
    [...users].map(([id, user]) => [id, user.name || t("Unnamed member")]),
  );
  for (const id of ids)
    if (!names.has(id)) {
      const known = typeof people[id] === "string" && people[id];
      names.set(id, selectedNames.get(id) || known || t("Unavailable member"));
    }
  function select(next: string[]) {
    setSelectedNames(new Map(next.map((id) => [id, names.get(id)])));
    onChange(next);
  }
  const props = {
    autoFocus: true,
    searchable: true,
    clearable: true,
    "aria-label": label,
    data: [...names].map(([value, label]) => ({ value, label })),
    onSearchChange: setQuery,
    nothingFoundMessage: t("No users found"),
    error: isError ? t("Could not load members") : undefined,
    comboboxProps: { withinPortal: false },
    filter: ({ options }) => options,
    renderOption: ({
      option,
    }: {
      option: { value: string; label: string };
    }) => {
      const user = users.get(option.value);
      return (
        <Group gap="xs" wrap="nowrap">
          <CustomAvatar
            size={24}
            avatarUrl={user?.avatarUrl}
            name={option.label}
          />
          <div>
            <Text size="sm">{option.label}</Text>
            {user?.email && (
              <Text size="xs" c="dimmed">
                {user.email}
              </Text>
            )}
          </div>
        </Group>
      );
    },
  };
  return settings.personLimit === 1 ? (
    <Select
      {...props}
      value={ids[0] ?? null}
      onChange={(id) => select(id ? [id] : [])}
    />
  ) : (
    <MultiSelect {...props} value={ids} onChange={select} hidePickedOptions />
  );
}

export function ChoicePropertyInput(props: InputProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  if (props.kind === "person") return <PersonInput {...props} />;
  const { kind, options, settings = {}, label, value, onChange } = props;
  const keys = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? [value]
      : [];
  const available = [...new Set([...options, ...keys])];
  const candidate = query.trim();
  const creating =
    available.length < 100 &&
    validChoiceName(candidate) &&
    !available.includes(candidate) &&
    !available.some((key) => optionLabel(key, settings) === candidate);
  // Mantine indexes its items in an object. Prefix user-defined keys so e.g. “constructor” is an ordinary option.
  const item = (key: string) => ({
    value: "/" + key,
    label: optionLabel(key, settings),
  });
  const data =
    kind === "status"
      ? statusGroups
          .map((group) => ({
            group: t(group),
            items: available
              .filter(
                (key) =>
                  (optionMetadata(key, settings).group ?? "To-do") === group,
              )
              .map(item),
          }))
          .filter(({ items }) => items.length)
      : available.map(item);
  const choices = creating
    ? [
        ...data,
        {
          value: "/" + candidate,
          label: t("Create “{{name}}”", { name: candidate }),
        },
      ]
    : data;
  const input = {
    autoFocus: true,
    searchable: true,
    clearable: true,
    "aria-label": label,
    data: choices,
    onSearchChange: setQuery,
    nothingFoundMessage: t("No options found"),
    comboboxProps: { withinPortal: false },
    renderOption: ({ option }: { option: { value: string; label: string } }) =>
      creating && option.value === "/" + candidate ? (
        option.label
      ) : (
        <OptionTag
          kind={kind}
          options={options}
          settings={settings}
          option={option.value.slice(1)}
        />
      ),
  };
  return kind === "multi-select" ? (
    <MultiSelect
      {...input}
      hidePickedOptions
      value={keys.map((key) => "/" + key)}
      onChange={(items) => onChange(items.map((s) => s.slice(1)))}
    />
  ) : (
    <Select
      {...input}
      value={keys.length ? "/" + keys[0] : null}
      onChange={(item) => onChange(item === null ? null : item.slice(1))}
    />
  );
}
