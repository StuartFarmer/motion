import {
  Button,
  Checkbox,
  Group,
  Popover,
  MultiSelect,
  NativeSelect,
  Stack,
  Text,
  Textarea,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useMutation } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  acceptsPropertyValue,
  isChoiceProperty,
  propertyKinds,
  type PropertyKind,
  type PropertyValue,
  type RecordProperty,
} from "@docmost/editor-ext";
import {
  IconAlignLeft,
  IconCalendar,
  IconChevronRight,
  IconSwitchHorizontal,
  IconTrash,
  IconCheckbox,
  IconChevronDown,
  IconHash,
  IconLink,
  IconList,
  IconPlus,
} from "@tabler/icons-react";
import styles from "./database.module.css";
import api from "@/lib/api-client";

type PropertyData = {
  titleProperty: RecordProperty;
  properties: RecordProperty[];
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
  });
}

const labels: Record<PropertyKind, string> = {
  text: "Text",
  number: "Number",
  date: "Date",
  checkbox: "Checkbox",
  url: "URL",
  select: "Select",
  "multi-select": "Multi-select",
};

function errorText(error: unknown, fallback: string) {
  const message = (error as { response?: { data?: { message?: unknown } } })
    ?.response?.data?.message;
  return typeof message === "string" ? message : fallback;
}

export function displayValue(value: PropertyValue) {
  if (value === null || value === undefined) return "—";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

const typeIcons = {
  text: IconAlignLeft,
  number: IconHash,
  date: IconCalendar,
  checkbox: IconCheckbox,
  url: IconLink,
  select: IconChevronDown,
  "multi-select": IconList,
};

export function PropertyIcon({ kind }: { kind: PropertyKind }) {
  const Icon = typeIcons[kind];
  return <Icon size={16} stroke={1.7} aria-hidden="true" />;
}

type HeaderProps = {
  pageId: string;
  blockId: string;
  property?: RecordProperty;
  refresh: () => Promise<unknown>;
};

export function PropertyHeader({
  pageId,
  blockId,
  property,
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
                    panel.current?.querySelector("button")?.focus();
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
                  {property.name}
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
        aria-labelledby={undefined}
        aria-label={title}
        onKeyDown={(event) => {
          if (adding && event.key === "Escape") {
            event.stopPropagation();
            close();
          }
          if (
            adding &&
            event.shiftKey &&
            event.key === "Tab" &&
            event.target === panel.current?.querySelector("button")
          ) {
            event.preventDefault();
            input.current?.focus();
          }
        }}
      >
        {session && (
          <PropertySettings
            pageId={pageId}
            blockId={blockId}
            property={session.property}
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
  const [kind, setKind] = useState<PropertyKind>(property?.kind ?? "text");
  const [choices, setChoices] = useState(property?.options.join("\n") ?? "");
  const [pane, setPane] = useState<"main" | "types" | "choices" | "delete">(
    property ? "main" : "types",
  );
  const changeTypeButton = useRef<HTMLButtonElement>(null);
  const isTitle = property?.id === blockId;
  const dirty =
    !property ||
    name.trim() !== property.name ||
    property.kind !== kind ||
    (isChoiceProperty(kind) && choices !== property.options.join("\n"));
  const save = useMutation({
    mutationFn: (next: PropertyKind | "delete") => {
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
        kind: next,
        options: isChoiceProperty(next)
          ? choices
              .split("\n")
              .map((s) => s.trim())
              .filter(Boolean)
          : [],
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
        if (dirty && name.trim() && !save.isPending && pane !== "delete")
          save.mutate(kind);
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
              onClick={() => setPane(pane === "types" ? "main" : "types")}
            >
              <IconSwitchHorizontal size={16} />
              {t("Change type")}
              <span>{t(labels[kind])}</span>
              <IconChevronRight size={14} />
            </button>
            {isChoiceProperty(kind) && (
              <button
                type="button"
                className={styles.action}
                aria-expanded={pane === "choices"}
                onClick={() => setPane(pane === "choices" ? "main" : "choices")}
              >
                <IconList size={16} />
                {t("Edit choices")}
              </button>
            )}
          </div>
        )}
        {pane === "types" && (
          <div
            role="group"
            aria-label={t("Property type")}
            className={styles.typeGroup}
          >
            <Text size="xs" fw={600} c="dimmed" mb={4}>
              {t("Select type")}
            </Text>
            <div className={styles.typeGrid}>
              {propertyKinds.map((value) => (
                <button
                  key={value}
                  type="button"
                  disabled={save.isPending}
                  aria-pressed={kind === value}
                  className={styles.typeOption}
                  onClick={() => {
                    setKind(value);
                    if (!property && !isChoiceProperty(value) && name.trim())
                      save.mutate(value);
                    if (property) {
                      setPane(isChoiceProperty(value) ? "choices" : "main");
                      changeTypeButton.current?.focus();
                    }
                  }}
                >
                  <PropertyIcon kind={value} />
                  {t(labels[value])}
                </button>
              ))}
            </div>
          </div>
        )}
        {isChoiceProperty(kind) && (!property || pane === "choices") && (
          <Textarea
            label={t("Choices (one per line)")}
            autosize
            minRows={3}
            required
            value={choices}
            onChange={(event) => setChoices(event.currentTarget.value)}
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
            disabled={
              !name.trim() ||
              save.isPending ||
              (isChoiceProperty(kind) && !choices.trim())
            }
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

export function PropertyCell({
  pageId,
  blockId,
  recordId,
  title,
  property,
  value,
  editable,
  refresh,
}: {
  pageId: string;
  blockId: string;
  recordId: string;
  title: string;
  property: RecordProperty;
  value: PropertyValue;
  editable: boolean;
  refresh: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const label = property.name + " · " + (title || t("Untitled"));
  if (editing && editable) {
    return (
      <CellEditor
        property={property}
        value={value}
        label={label}
        close={() => setEditing(false)}
        commit={async (next, previous) => {
          await setDatabaseCell(
            pageId,
            blockId,
            recordId,
            property,
            next,
            previous,
          );
          await refresh();
        }}
      />
    );
  }
  const formatted =
    isChoiceProperty(property.kind) && value !== null ? (
      <span className={styles.tags}>
        {(Array.isArray(value) ? value : [String(value)]).map((choice) => (
          <span
            key={choice}
            className={styles.tag}
            data-color={property.options.indexOf(choice) % 5}
          >
            {choice}
          </span>
        ))}
      </span>
    ) : (
      displayValue(value)
    );
  return editable ? (
    <UnstyledButton
      aria-label={label}
      title={label}
      w="100%"
      mih={28}
      onClick={() => setEditing(true)}
    >
      {formatted}
    </UnstyledButton>
  ) : (
    <Text size="sm">{formatted}</Text>
  );
}

function CellEditor({
  property,
  value,
  label,
  close,
  commit,
}: {
  property: RecordProperty;
  value: PropertyValue;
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
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending && acceptsPropertyValue(property, next))
          save.mutate(next);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !save.isPending) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <Stack gap={4} miw={160}>
        {property.kind === "multi-select" ? (
          <MultiSelect
            autoFocus
            aria-label={label}
            data={property.options}
            value={Array.isArray(draft) ? draft : []}
            onChange={setDraft}
            clearable
          />
        ) : property.kind === "select" ? (
          <NativeSelect
            autoFocus
            aria-label={label}
            data={["", ...property.options]}
            value={String(draft ?? "")}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
        ) : property.kind === "checkbox" ? (
          <Checkbox
            autoFocus
            label={property.name}
            checked={draft === true}
            onChange={(event) => setDraft(event.currentTarget.checked)}
          />
        ) : (
          <TextInput
            autoFocus
            aria-label={label}
            type={property.kind}
            step={property.kind === "number" ? "any" : undefined}
            value={String(draft ?? "")}
            onChange={(event) => setDraft(event.currentTarget.value)}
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
            disabled={save.isPending || !acceptsPropertyValue(property, next)}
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
          {value !== null && (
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
