import {
  Button,
  Group,
  Modal,
  NativeSelect,
  Stack,
  TextInput,
} from "@mantine/core";
import {
  IconLayoutKanban,
  IconPencil,
  IconPlus,
  IconTable,
} from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { v4 as uuid } from "uuid";
import type {
  DatabaseLayout,
  DatabaseViewSettings,
  NamedDatabaseView,
} from "@docmost/editor-ext";
import styles from "./database.module.css";

export function DatabaseViewTabs({
  views,
  current,
  onSelect,
  onChange,
  groupBy,
  viewSettings,
  layout,
  compact,
}: {
  views: NamedDatabaseView[];
  current: string;
  layout: DatabaseLayout;
  compact?: boolean;
  groupBy?: string;
  viewSettings?: DatabaseViewSettings | null;
  onSelect: (id: string) => void;
  onChange?: (views: NamedDatabaseView[]) => void;
}) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<"add" | "edit" | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<DatabaseLayout>("table");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const selected = views.find((v) => v.id === current);
  const tabs = [
    { id: "table", name: t("Table"), layout: "table" },
    { id: "board", name: t("Board"), layout: "board" },
    ...views,
  ];
  const duplicate = tabs.some(
    (v) =>
      !(dialog === "edit" && v.id === current) &&
      v.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase(),
  );
  function open(mode: "add" | "edit") {
    setName(mode === "edit" ? (selected?.name ?? "") : "");
    setKind(layout);
    setConfirmDelete(false);
    setDialog(mode);
  }
  return (
    <>
      <div
        className={styles.viewTabs}
        aria-label={t("Database view")}
        role="group"
      >
        {compact ? (
          <NativeSelect
            size="xs"
            variant="unstyled"
            aria-label={t("Database view")}
            value={current}
            leftSection={
              layout === "table" ? (
                <IconTable size={16} />
              ) : (
                <IconLayoutKanban size={16} />
              )
            }
            data={tabs.map(({ id, name }) => ({ value: id, label: name }))}
            onChange={(event) => onSelect(event.currentTarget.value)}
          />
        ) : (
          tabs.map((view) => {
            const Icon = view.layout === "table" ? IconTable : IconLayoutKanban;
            return (
              <button
                type="button"
                key={view.id}
                aria-pressed={current === view.id}
                className={styles.viewTab}
                onClick={() => onSelect(view.id)}
              >
                <Icon size={16} aria-hidden />
                {view.name}
              </button>
            );
          })
        )}
        {onChange && (
          <button
            className={styles.tabAction}
            type="button"
            aria-label={t("Add view")}
            title={t("Add view")}
            onClick={() => open("add")}
          >
            <IconPlus size={16} />
          </button>
        )}
        {onChange && selected && (
          <button
            className={styles.tabAction}
            type="button"
            aria-label={t("Edit view")}
            title={t("Edit view")}
            onClick={() => open("edit")}
          >
            <IconPencil size={15} />
          </button>
        )}
      </div>
      {onChange && dialog && (
        <Modal
          opened
          onClose={() => setDialog(null)}
          size="sm"
          title={t(dialog === "edit" ? "Edit view" : "Add view")}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!name.trim() || duplicate) return;
              const view = {
                id: dialog === "edit" && selected ? selected.id : uuid(),
                name: name.trim(),
                layout: kind,
                groupBy,
                viewSettings: viewSettings ?? {},
              };
              onChange(
                dialog === "edit"
                  ? views.map((v) => (v.id === view.id ? view : v))
                  : [...views, view],
              );
              onSelect(view.id);
              setDialog(null);
            }}
          >
            <Stack gap="sm">
              <TextInput
                autoFocus
                data-autofocus
                label={t("View name")}
                maxLength={80}
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
                error={
                  duplicate ? t("A view already has this name") : undefined
                }
                required
              />
              <NativeSelect
                label={t("Layout")}
                value={kind}
                onChange={(event) =>
                  setKind(event.currentTarget.value as DatabaseLayout)
                }
                data={[
                  { value: "table", label: t("Table") },
                  { value: "board", label: t("Board") },
                ]}
              />
              <Group justify="space-between">
                {dialog === "edit" && selected && (
                  <Button
                    type="button"
                    color="red"
                    variant="subtle"
                    size="xs"
                    onClick={() => {
                      if (!confirmDelete) {
                        setConfirmDelete(true);
                        return;
                      }
                      onChange(views.filter((v) => v.id !== current));
                      onSelect(layout);
                      setDialog(null);
                    }}
                  >
                    {t(confirmDelete ? "Confirm delete view" : "Delete view")}
                  </Button>
                )}
                <Button
                  type="submit"
                  ms="auto"
                  size="xs"
                  disabled={duplicate || !name.trim()}
                >
                  {t(dialog === "edit" ? "Save" : "Create view")}
                </Button>
              </Group>
            </Stack>
          </form>
        </Modal>
      )}
    </>
  );
}
