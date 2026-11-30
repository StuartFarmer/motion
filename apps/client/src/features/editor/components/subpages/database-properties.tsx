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
import { useState } from "react";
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
  properties: RecordProperty[];
  cells: { recordId: string; propertyId: string; value: PropertyValue }[];
};

export async function getDatabaseProperties(pageId: string) {
  return (
    await api.post<PropertyData>("/team-databases/properties", { pageId })
  ).data;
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
  property?: RecordProperty;
  refresh: () => Promise<unknown>;
};

export function PropertyHeader({ pageId, property, refresh }: HeaderProps) {
  const { t } = useTranslation();
  // Capture the revision being edited, even if a teammate changes it during polling.
  const [session, setSession] = useState<{ property?: RecordProperty } | null>(
    null,
  );
  const title = property ? t("Edit column") : t("Add column");
  return (
    <Popover
      opened={!!session}
      onChange={(open) => setSession(open ? { property } : null)}
      position={property ? "bottom-start" : "bottom-end"}
      offset={2}
      withinPortal
      width="min(320px, calc(100vw - 24px))"
      trapFocus
      returnFocus
      shadow="md"
    >
      <Popover.Target>
        <button
          type="button"
          className={styles.columnHead}
          title={title}
          aria-label={property?.name ?? title}
          aria-expanded={!!session}
          onClick={() => setSession(session ? null : { property })}
        >
          {property ? (
            <>
              <PropertyIcon kind={property.kind} />
              {property.name}
            </>
          ) : (
            <IconPlus size={17} aria-hidden="true" />
          )}
        </button>
      </Popover.Target>
      <Popover.Dropdown className={styles.propertyPanel} aria-label={title}>
        {session && (
          <PropertySettings
            pageId={pageId}
            property={session.property}
            refresh={refresh}
            close={() => setSession(null)}
          />
        )}
      </Popover.Dropdown>
    </Popover>
  );
}

function PropertySettings({
  pageId,
  property,
  refresh,
  close,
}: HeaderProps & { close: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(property?.name ?? "");
  const [kind, setKind] = useState<PropertyKind>(property?.kind ?? "text");
  const [choices, setChoices] = useState(property?.options.join("\n") ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const save = useMutation({
    mutationFn: (remove: boolean) => {
      const identity = {
        pageId,
        id: property?.id,
        revision: property?.revision,
      };
      if (remove) return api.post("/team-databases/remove-property", identity);
      return api.post("/team-databases/save-property", {
        ...identity,
        name: name.trim(),
        kind,
        options: isChoiceProperty(kind)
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
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending) save.mutate(false);
      }}
    >
      <Stack gap="xs">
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
                aria-pressed={kind === value}
                className={styles.typeOption}
                onClick={() => setKind(value)}
              >
                <PropertyIcon kind={value} />
                {t(labels[value])}
              </button>
            ))}
          </div>
        </div>
        {isChoiceProperty(kind) && (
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
        <Group justify="space-between">
          <Button type="submit" disabled={!name.trim() || save.isPending}>
            {t("Save column")}
          </Button>
          {property && (
            <Button
              type="button"
              variant="subtle"
              color="red"
              disabled={save.isPending}
              onClick={() => setConfirmDelete(true)}
            >
              {t("Delete column")}
            </Button>
          )}
        </Group>
        {confirmDelete && (
          <Group>
            <Text size="sm">{t("Delete this column and all its values?")}</Text>
            <Button
              type="button"
              color="red"
              disabled={save.isPending}
              onClick={() => save.mutate(true)}
            >
              {t("Delete")}
            </Button>
            <Button
              type="button"
              variant="default"
              onClick={() => setConfirmDelete(false)}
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
  recordId,
  title,
  property,
  value,
  editable,
  refresh,
}: {
  pageId: string;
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
          await api.post("/team-databases/set-cell", {
            pageId,
            recordId,
            id: property.id,
            revision: property.revision,
            value: next,
            previous,
          });
          await refresh();
        }}
      />
    );
  }
  const formatted = displayValue(value);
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
