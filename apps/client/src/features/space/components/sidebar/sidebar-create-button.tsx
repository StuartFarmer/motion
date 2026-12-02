import { useState } from "react";
import { useStore } from "jotai";
import { treeDataAtom } from "@/features/page/tree/atoms/tree-data-atom";
import { spaceRoots } from "@/features/page/tree/utils";
import {
  ActionIcon,
  Button,
  Group,
  Modal,
  Stack,
  Textarea,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { createFullPageTable } from "@/features/page/full-page-table";

type CreatePage = (
  details?: ReturnType<typeof createFullPageTable>,
) => Promise<void>;

export function SidebarCreateButton({
  kind,
  createPage,
  spaceId,
}: {
  kind: "page" | "table";
  createPage: CreatePage;
  spaceId: string;
}) {
  const { t } = useTranslation();
  const store = useStore();
  const [suggestedName, setSuggestedName] = useState<string | null>(null);
  const label = kind === "table" ? t("Create table") : t("Create page");

  function openTable() {
    const names = new Set(
      spaceRoots(store.get(treeDataAtom), spaceId).map((page) => page.name),
    );
    const prefix = t("Table") + "-";
    let number = 1;
    while (names.has(prefix + number)) number++;
    setSuggestedName(prefix + number);
  }
  return (
    <>
      <Tooltip label={label} withArrow position="right">
        <ActionIcon
          variant="default"
          size={18}
          aria-label={label}
          aria-haspopup={kind === "table" ? "dialog" : undefined}
          onClick={
            kind === "table"
              ? openTable
              : () => void createPage().catch(() => {})
          }
        >
          <IconPlus />
        </ActionIcon>
      </Tooltip>
      {suggestedName && (
        <CreateTableModal
          createPage={createPage}
          suggestedName={suggestedName}
          close={() => setSuggestedName(null)}
        />
      )}
    </>
  );
}

function CreateTableModal({
  createPage,
  suggestedName,
  close,
}: {
  createPage: CreatePage;
  suggestedName: string;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(suggestedName);
  const [description, setDescription] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || pending) return;
    setPending(true);
    try {
      await createPage(createFullPageTable(name, description ?? ""));
      close();
    } catch {
      // The create mutation shows the error. Keep the form available for retry.
      setPending(false);
    }
  }

  return (
    <Modal
      opened
      onClose={close}
      title={t("Create table")}
      centered
      size="md"
      withCloseButton={!pending}
      closeOnEscape={!pending}
      closeOnClickOutside={!pending}
    >
      <form onSubmit={submit}>
        <Stack>
          <TextInput
            label={t("Table name")}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            required
            disabled={pending}
            onFocus={(event) => {
              if (name === suggestedName) event.currentTarget.select();
            }}
            data-autofocus
          />
          {description !== null && (
            <Textarea
              label={t("Description")}
              value={description}
              onChange={(event) => setDescription(event.currentTarget.value)}
              disabled={pending}
              autoFocus
              rows={3}
            />
          )}
          <Group justify="space-between" gap="xs">
            {description === null && (
              <Button
                variant="subtle"
                color="gray"
                size="compact-sm"
                leftSection={<IconPlus size={14} />}
                onClick={() => setDescription("")}
                disabled={pending}
              >
                {t("Add description")}
              </Button>
            )}
            <Group gap="xs" ml="auto">
              <Button variant="default" onClick={close} disabled={pending}>
                {t("Cancel")}
              </Button>
              <Button type="submit" disabled={!name.trim()} loading={pending}>
                {t("Create table")}
              </Button>
            </Group>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
