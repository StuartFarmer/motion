import {
  Button,
  Checkbox,
  Group,
  Popover,
  Stack,
  Text,
  Textarea,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useId, useRef, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import {
  acceptsPropertyValue,
  acceptsText,
  acceptsDefinition,
  changePropertyKind,
  type PropertyDefinition,
  formatDate,
  pageField,
  propertyTypes,
  isChoiceProperty,
  isModelProperty,
  hasOptions,
  newChoices,
  propertyKinds,
  type PropertyKind,
  type PropertySettings as Settings,
  type PropertyValue,
  type RecordProperty,
} from "@docmost/editor-ext";
import {
  IconAlignLeft,
  IconCalendar,
  IconCheck,
  IconChevronRight,
  IconSwitchHorizontal,
  IconTrash,
  IconCheckbox,
  IconChevronDown,
  IconHash,
  IconLink,
  IconList,
  IconPlus,
  IconAt,
  IconPhone,
  IconMathFunction,
  IconUsers,
  IconClock,
  IconCircleDot,
  IconPencil,
  IconSearch,
  IconSum,
} from "@tabler/icons-react";
import styles from "./database.module.css";
import api from "@/lib/api-client";
import {
  ChoicePropertyInput,
  ChoicePropertySettings,
  ChoicePropertyValue,
} from "./property-choice";
import { DatePropertyInput, DatePropertySettings } from "./property-date";
import {
  FormulaValue,
  NumberPropertyValue,
  NumberPropertySettings,
  TextPropertyValue,
} from "./property-scalar";
import {
  ModelPropertySettings,
  RelationInput,
  RelationValue,
  type LinkedRecords,
} from "./property-model";

type PropertyData = {
  linkedRecords?: LinkedRecords;
  titleProperty: RecordProperty;
  properties: RecordProperty[];
  people?: Record<string, string>;
  cells: { recordId: string; propertyId: string; value: PropertyValue }[];
};

export async function getDatabaseProperties(pageId: string, blockId: string) {
  return (
    await api.post<PropertyData>("/team-databases/properties", {
      pageId,
      blockId,
    })
  ).data;
}

export function setDatabaseCell(
  pageId: string,
  blockId: string,
  recordId: string,
  property: RecordProperty,
  value: PropertyValue,
  previous: PropertyValue,
) {
  return api.post("/team-databases/set-cell", {
    pageId,
    blockId,
    recordId,
    id: property.id,
    revision: property.revision,
    value,
    previous,
    ...(newChoices(property, value).length && { addChoices: true }),
  });
}

function errorText(error: unknown, fallback: string) {
  const message = (error as { response?: { data?: { message?: unknown } } })
    ?.response?.data?.message;
  return typeof message === "string" ? message : fallback;
}

const typeIcons = {
  text: IconAlignLeft,
  number: IconHash,
  date: IconCalendar,
  checkbox: IconCheckbox,
  url: IconLink,
  select: IconChevronDown,
  "multi-select": IconList,
  status: IconCircleDot,
  person: IconUsers,
  email: IconAt,
  phone: IconPhone,
  formula: IconMathFunction,
  relation: IconLink,
  lookup: IconSearch,
  rollup: IconSum,
  "created-time": IconClock,
  "edited-time": IconClock,
  "created-by": IconUsers,
  "edited-by": IconUsers,
} satisfies Record<PropertyKind, typeof IconList>;

export function PropertyIcon({ kind }: { kind: PropertyKind }) {
  const Icon = typeIcons[kind];
  return <Icon size={16} stroke={1.7} aria-hidden="true" />;
}

type HeaderProps = {
  pageId: string;
  blockId: string;
  property?: RecordProperty;
  properties: RecordProperty[];
  refresh: () => Promise<unknown>;
};

export function PropertyHeader({
  pageId,
  blockId,
  property,
  properties,
  refresh,
  showAddLabel,
}: HeaderProps & { showAddLabel?: boolean }) {
  const { t } = useTranslation();
  // Capture the revision being edited, even if a teammate changes it during polling.
  const [session, setSession] = useState<{ property?: RecordProperty } | null>(
    null,
  );
  const [name, setName] = useState("");
  const formId = useId();
  const dialogTitleId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const title = property ? t("Edit column") : t("Add column");
  const adding = !!session && !property;
  function close() {
    setSession((open) => (open === session ? null : open));
    requestAnimationFrame(() => trigger.current?.focus());
  }
  return (
    <Popover
      opened={!!session}
      onDismiss={() => setSession(null)}
      closeOnEscape={!adding}
      position="bottom-start"
      offset={2}
      withinPortal
      width="min(320px, calc(100vw - 24px))"
      trapFocus={!adding}
      returnFocus={!adding}
      shadow="md"
    >
      <Popover.Target>
        <div>
          {adding ? (
            <div className={styles.newHeader}>
              <IconPlus size={16} aria-hidden="true" />
              <input
                aria-label={t("Column name")}
                placeholder={t("Type property name…")}
                form={formId}
                ref={input}
                autoFocus
                required
                maxLength={80}
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    close();
                  }
                  if (
                    event.key === "ArrowDown" ||
                    (event.key === "Tab" && !event.shiftKey)
                  ) {
                    event.preventDefault();
                    panel.current?.querySelector("input")?.focus();
                  }
                }}
              />
            </div>
          ) : (
            <button
              ref={trigger}
              type="button"
              className={styles.columnHead}
              title={title}
              aria-label={property?.name ?? title}
              aria-haspopup="dialog"
              aria-expanded={!!session}
              onClick={() => {
                setName(property?.name ?? "");
                setSession(session ? null : { property });
              }}
            >
              {property ? (
                <>
                  <PropertyIcon kind={property.kind} />
                  <span>{property.name}</span>
                  <IconChevronDown
                    className={styles.headerChevron}
                    size={13}
                    aria-hidden
                  />
                </>
              ) : (
                <>
                  <IconPlus size={17} aria-hidden="true" />
                  {showAddLabel && t("Add property")}
                </>
              )}
            </button>
          )}
        </div>
      </Popover.Target>
      <Popover.Dropdown
        ref={panel}
        className={styles.propertyPanel}
        aria-labelledby={dialogTitleId}
        onKeyDown={(event) => {
          if (adding && event.key === "Escape") {
            event.stopPropagation();
            close();
          }
          if (
            adding &&
            event.shiftKey &&
            event.key === "Tab" &&
            event.target === panel.current?.querySelector("input")
          ) {
            event.preventDefault();
            input.current?.focus();
          }
        }}
      >
        <span id={dialogTitleId} hidden>
          {title}
        </span>
        {session && (
          <PropertySettings
            pageId={pageId}
            blockId={blockId}
            property={session.property}
            properties={properties}
            refresh={refresh}
            close={close}
            formId={formId}
            name={name}
            setName={setName}
          />
        )}
      </Popover.Dropdown>
    </Popover>
  );
}

function PropertySettings({
  pageId,
  blockId,
  property,
  properties,
  refresh,
  close,
  formId,
  name,
  setName,
}: HeaderProps & {
  close: () => void;
  formId: string;
  name: string;
  setName: (name: string) => void;
}) {
  const { t } = useTranslation();
  const [definition, setDefinition] = useState<PropertyDefinition>(
    property ?? { kind: "text", options: [] },
  );
  const { kind, options: choices, settings = {} } = definition;
  const [pane, setPane] = useState<"main" | "types" | "delete">(
    property ? "main" : "types",
  );
  const [typeSearch, setTypeSearch] = useState("");
  const matchingKinds = propertyKinds.filter((value) =>
    t(propertyTypes[value].label)
      .toLocaleLowerCase()
      .includes(typeSearch.trim().toLocaleLowerCase()),
  );
  const changeTypeButton = useRef<HTMLButtonElement>(null);
  const isTitle = property?.id === blockId;
  const typeOptions = useQuery({
    queryKey: [
      "team-database-type-options",
      pageId,
      blockId,
      property?.id,
      property?.revision,
    ],
    queryFn: async () =>
      (
        await api.post<{ kinds: PropertyKind[] }>(
          "/team-databases/type-options",
          {
            pageId,
            blockId,
            id: property?.id,
            revision: property?.revision,
          },
        )
      ).data.kinds,
    enabled: !!property && !isTitle && pane === "types",
    staleTime: 0,
    retry: false,
  });
  const dirty =
    !property ||
    name.trim() !== property.name ||
    property.kind !== kind ||
    JSON.stringify(choices) !== JSON.stringify(property.options) ||
    JSON.stringify(settings) !== JSON.stringify(property.settings ?? {});
  const valid = acceptsDefinition(definition);
  const save = useMutation({
    mutationFn: (next: PropertyDefinition | "delete") => {
      const identity = {
        pageId,
        blockId,
        id: property?.id,
        revision: property?.revision,
      };
      if (next === "delete")
        return api.post("/team-databases/remove-property", identity);
      return api.post("/team-databases/save-property", {
        ...identity,
        name: name.trim(),
        kind: next.kind,
        options: next.options,
        ...((Object.keys(next.settings ?? {}).length || property?.settings) && {
          settings: next.settings ?? {},
        }),
      });
    },
    onSuccess: async () => {
      await refresh();
      close();
    },
  });
  return (
    <form
      id={formId}
      onSubmit={(event) => {
        event.preventDefault();
        if (
          valid &&
          dirty &&
          name.trim() &&
          !save.isPending &&
          pane !== "delete"
        )
          save.mutate(definition);
      }}
    >
      <Stack gap="xs">
        {property && (
          <TextInput
            aria-label={t("Column name")}
            placeholder={t("Type property name…")}
            leftSection={<PropertyIcon kind={kind} />}
            data-autofocus
            maxLength={80}
            required
            autoFocus
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        )}
        {isTitle && (
          <Text size="xs" c="dimmed">
            {t("Page title")}
          </Text>
        )}
        {property && !isTitle && pane !== "delete" && (
          <div className={styles.menuActions}>
            <button
              type="button"
              ref={changeTypeButton}
              aria-expanded={pane === "types"}
              className={styles.action}
              onClick={() => {
                setTypeSearch("");
                setPane(pane === "types" ? "main" : "types");
              }}
            >
              <IconSwitchHorizontal size={16} />
              {t("Change type")}
              <span>{t(propertyTypes[kind].label)}</span>
              <IconChevronRight size={14} />
            </button>
          </div>
        )}
        {pane === "types" && (
          <div
            role="group"
            aria-label={t("Property type")}
            className={styles.typeGroup}
          >
            <TextInput
              size="xs"
              leftSection={<IconSearch size={14} />}
              aria-label={t("Search field types")}
              placeholder={t("Search field types")}
              value={typeSearch}
              onChange={(event) => setTypeSearch(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowDown" && event.key !== "Enter") return;
                event.preventDefault();
                event.currentTarget
                  .closest('[role="group"]')
                  ?.querySelector<HTMLButtonElement>("button:enabled")
                  ?.focus();
              }}
            />
            <div className={styles.typeGrid}>
              {matchingKinds.map((value) => (
                <button
                  key={value}
                  type="button"
                  disabled={
                    save.isPending ||
                    (!!property &&
                      value !== property.kind &&
                      (typeOptions.isFetching ||
                        typeOptions.isError ||
                        !typeOptions.data?.includes(value)))
                  }
                  aria-pressed={kind === value}
                  className={styles.typeOption}
                  onClick={() => {
                    const next =
                      value === kind
                        ? definition
                        : changePropertyKind(property ?? definition, value);
                    setDefinition(next);
                    if (
                      !property &&
                      !isChoiceProperty(value) &&
                      !isModelProperty(value) &&
                      name.trim()
                    )
                      save.mutate(next);
                    if (property) {
                      setPane("main");
                      changeTypeButton.current?.focus();
                    }
                  }}
                >
                  <PropertyIcon kind={value} />
                  {t(propertyTypes[value].label)}
                  {kind === value && (
                    <IconCheck
                      className={styles.selectedType}
                      size={14}
                      aria-hidden
                    />
                  )}
                </button>
              ))}
              {!matchingKinds.length && (
                <Text size="xs" c="dimmed" p="xs">
                  {t("No matching types")}
                </Text>
              )}
            </div>
            {property && typeOptions.isFetching && (
              <Text size="xs" c="dimmed" role="status">
                {t("Checking column values…")}
              </Text>
            )}
            {property && typeOptions.isError && (
              <Text size="xs" role="alert">
                {errorText(
                  typeOptions.error,
                  t("Could not check column values"),
                )}{" "}
                <button
                  type="button"
                  className={styles.action}
                  onClick={() => typeOptions.refetch()}
                >
                  {t("Retry")}
                </button>
              </Text>
            )}
            {property &&
              typeOptions.isSuccess &&
              typeOptions.data.length < propertyKinds.length && (
                <Text size="xs" c="dimmed">
                  {t("Dimmed types cannot hold every value in this column.")}
                </Text>
              )}
          </div>
        )}
        {!isTitle && pane !== "delete" && (!property || pane === "main") && (
          <PropertyDefinitionSettings
            pageId={pageId}
            blockId={blockId}
            definition={definition}
            properties={properties.filter((p) => p.id !== property?.id)}
            setDefinition={setDefinition}
          />
        )}
        {save.isError && (
          <Text role="alert" c="red">
            {errorText(save.error, t("Could not save column"))}
          </Text>
        )}
        {property && !isTitle && pane !== "delete" && (
          <button
            type="button"
            className={styles.deleteAction}
            disabled={save.isPending}
            onClick={() => setPane("delete")}
          >
            <IconTrash size={16} />
            {t("Delete column")}
          </button>
        )}
        {dirty && pane !== "delete" && (
          <Button
            type="submit"
            size="xs"
            disabled={!name.trim() || save.isPending || !valid}
          >
            {t("Save column")}
          </Button>
        )}
        {pane === "delete" && (
          <Group>
            <Text size="sm">{t("Delete this column and all its values?")}</Text>
            <Button
              type="button"
              color="red"
              disabled={save.isPending}
              onClick={() => save.mutate("delete")}
            >
              {t("Delete")}
            </Button>
            <Button
              type="button"
              variant="default"
              onClick={() => setPane("main")}
            >
              {t("Cancel")}
            </Button>
          </Group>
        )}
      </Stack>
    </form>
  );
}

export function PropertyDefinitionSettings({
  pageId,
  blockId,
  definition,
  properties,
  setDefinition,
}: {
  pageId: string;
  blockId: string;
  definition: PropertyDefinition;
  properties: RecordProperty[];
  setDefinition: (next: PropertyDefinition) => void;
}) {
  const { t } = useTranslation();
  const { kind, settings = {}, options: choices } = definition;
  const setSettings = (settings: Settings) =>
    setDefinition({ ...definition, settings });
  return (
    <>
      {(isChoiceProperty(kind) || kind === "person") && (
        <ChoicePropertySettings
          key={kind}
          kind={kind}
          options={choices}
          settings={settings}
          onChange={(options, config) => {
            setDefinition({ kind, options, settings: config });
          }}
        />
      )}
      {propertyTypes[kind].atom === "datetime" && (
        <DatePropertySettings settings={settings} onChange={setSettings} />
      )}
      {kind === "number" && (
        <NumberPropertySettings settings={settings} onChange={setSettings} />
      )}
      {isModelProperty(kind) && (
        <ModelPropertySettings
          pageId={pageId}
          blockId={blockId}
          kind={kind}
          settings={settings}
          properties={properties}
          onChange={setSettings}
        />
      )}
      {kind === "url" && (
        <Checkbox
          label={t("Show full URL")}
          checked={!!settings.showFullUrl}
          onChange={(event) =>
            setSettings({ showFullUrl: event.currentTarget.checked })
          }
        />
      )}
    </>
  );
}

export function PropertyContent({
  property,
  value,
  people = {},
  linkedRecords = {},
}: {
  property: RecordProperty;
  value: PropertyValue;
  people?: Record<string, string>;
  linkedRecords?: LinkedRecords;
}) {
  const { t } = useTranslation();
  if (value === null || value === undefined) return <>—</>;
  switch (property.kind) {
    case "relation":
      return (
        <RelationValue
          ids={Array.isArray(value) ? value : []}
          linkedRecords={linkedRecords}
        />
      );
    case "lookup":
      return (
        <>{Array.isArray(value) && value.length ? value.join(", ") : "—"}</>
      );
    case "rollup":
      return <>{typeof value === "number" ? value : "—"}</>;
    case "number":
      return (
        <NumberPropertyValue
          value={Number(value)}
          settings={property.settings}
        />
      );
    case "date":
    case "created-time":
    case "edited-time":
      return <>{formatDate(String(value), property.settings)}</>;
    case "select":
    case "multi-select":
    case "status":
    case "person":
      return (
        <ChoicePropertyValue {...property} value={value} people={people} />
      );
    case "created-by":
    case "edited-by":
      return (
        <ChoicePropertyValue
          kind="person"
          options={[]}
          value={value}
          people={people}
        />
      );
    case "checkbox":
      return <>{value ? t("Yes") : t("No")}</>;
    default:
      return (
        <TextPropertyValue
          kind={property.kind}
          value={String(value)}
          showFullUrl={
            property.kind === "url" && property.settings?.showFullUrl
          }
        />
      );
  }
}

export function PropertyCell({
  onCommit,
  pageId,
  blockId,
  title,
  property,
  value,
  editable,
  people,
  linkedRecords = {},
}: {
  pageId: string;
  blockId: string;
  onCommit: (next: PropertyValue, previous: PropertyValue) => Promise<void>;
  title: string;
  property: RecordProperty;
  value: PropertyValue;
  editable: boolean;
  linkedRecords?: LinkedRecords;
  people?: Record<string, string>;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const label = property.name + " · " + (title || t("Untitled"));
  const formatted = (
    <PropertyContent
      property={property}
      value={value}
      people={people}
      linkedRecords={linkedRecords}
    />
  );
  if (
    pageField(property.kind) ||
    property.kind === "lookup" ||
    property.kind === "rollup" ||
    (property.kind === "relation" && !property.settings?.targetBlockId)
  )
    return formatted;
  if (editing && editable) {
    return (
      <CellEditor
        pageId={pageId}
        blockId={blockId}
        linkedRecords={linkedRecords}
        property={property}
        value={value}
        people={people}
        label={label}
        close={() => setEditing(false)}
        commit={onCommit}
      />
    );
  }
  if (
    editable &&
    value &&
    ["url", "email", "phone", "relation"].includes(property.kind)
  )
    return (
      <div className={styles.recordName}>
        {formatted}
        <button
          type="button"
          aria-label={label}
          onClick={() => setEditing(true)}
        >
          <IconPencil size={14} />
        </button>
      </div>
    );
  if (!editable) return <Text size="sm">{formatted}</Text>;
  const editButton = (content: ReactElement) => (
    <UnstyledButton
      aria-label={label}
      title={property.kind === "formula" ? undefined : label}
      w="100%"
      mih={28}
      onClick={() => setEditing(true)}
    >
      {content}
    </UnstyledButton>
  );
  if (property.kind === "formula" && acceptsText("formula", value))
    return <FormulaValue value={value} editButton={editButton} />;
  return editButton(formatted);
}

function CellEditor({
  pageId,
  blockId,
  linkedRecords,
  property,
  value,
  people,
  label,
  close,
  commit,
}: {
  pageId: string;
  blockId: string;
  linkedRecords: LinkedRecords;
  property: RecordProperty;
  value: PropertyValue;
  people?: Record<string, string>;
  label: string;
  close: () => void;
  commit: (next: PropertyValue, previous: PropertyValue) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [previous] = useState(value);
  const [draft, setDraft] = useState<PropertyValue>(value);
  const save = useMutation({
    mutationFn: (next: PropertyValue) => commit(next, previous),
    onSuccess: close,
  });
  let next = draft;
  if (draft === "" || (Array.isArray(draft) && draft.length === 0)) next = null;
  else if (property.kind === "number" && draft !== null) next = Number(draft);
  const extra = newChoices(property, next);
  const definition = extra.length
    ? { ...property, options: [...property.options, ...extra] }
    : property;
  const valid =
    acceptsPropertyValue(definition, next) &&
    (!extra.length || acceptsDefinition(definition));
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending && valid) save.mutate(next);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !save.isPending) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <Stack gap={4} miw={160}>
        {property.kind === "relation" ? (
          <RelationInput
            pageId={pageId}
            blockId={blockId}
            settings={property.settings}
            ids={Array.isArray(draft) ? draft : []}
            linkedRecords={linkedRecords}
            label={label}
            onChange={setDraft}
          />
        ) : hasOptions(property) || property.kind === "person" ? (
          <ChoicePropertyInput
            kind={property.kind}
            options={property.options}
            settings={property.settings}
            value={draft}
            onChange={setDraft}
            label={label}
            people={people}
          />
        ) : property.kind === "date" ? (
          <DatePropertyInput
            label={label}
            value={String(draft ?? "")}
            onChange={setDraft}
          />
        ) : property.kind === "checkbox" ? (
          <Checkbox
            autoFocus
            label={property.name}
            checked={draft === true}
            onChange={(event) => setDraft(event.currentTarget.checked)}
          />
        ) : property.kind === "text" || property.kind === "formula" ? (
          <Textarea
            autoFocus
            aria-label={label}
            autosize
            minRows={2}
            maxLength={10000}
            value={String(draft ?? "")}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
        ) : (
          <TextInput
            autoFocus
            aria-label={label}
            type={property.kind === "phone" ? "tel" : property.kind}
            step={property.kind === "number" ? "any" : undefined}
            value={
              typeof draft === "number" && Number.isNaN(draft)
                ? ""
                : String(draft ?? "")
            }
            error={
              !valid &&
              t("Enter a valid {{type}}", {
                type: t(propertyTypes[property.kind].label),
              })
            }
            onChange={(event) => {
              const field = event.currentTarget;
              setDraft(
                property.kind === "number" && field.validity.badInput
                  ? NaN
                  : field.value,
              );
            }}
          />
        )}
        {save.isError && (
          <Text role="alert" size="xs" c="red">
            {errorText(save.error, t("Could not save cell"))}
          </Text>
        )}
        <Group gap={4}>
          <Button
            type="submit"
            size="compact-xs"
            disabled={save.isPending || !valid}
          >
            {t("Save")}
          </Button>
          <Button
            type="button"
            size="compact-xs"
            variant="subtle"
            disabled={save.isPending}
            onClick={close}
          >
            {t("Cancel")}
          </Button>
          {value !== null && property.kind !== "date" && (
            <Button
              type="button"
              size="compact-xs"
              variant="subtle"
              disabled={save.isPending}
              onClick={() => save.mutate(null)}
            >
              {t("Clear")}
            </Button>
          )}
        </Group>
      </Stack>
    </form>
  );
}
