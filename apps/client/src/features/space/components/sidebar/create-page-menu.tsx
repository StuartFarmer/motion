import { useState } from "react";
import { useStore } from "jotai";
import { treeDataAtom } from "@/features/page/tree/atoms/tree-data-atom";
import { spaceRoots } from "@/features/page/tree/utils";
import {
  Button,
  Group,
  Menu,
  Modal,
  Stack,
  Textarea,
  TextInput,
} from "@mantine/core";
import {
  IconChevronDown,
  IconFileText,
  IconPlus,
  IconTable,
} from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { createFullPageTable } from "@/features/page/full-page-table";

type CreatePage = (
  details?: ReturnType<typeof createFullPageTable>,
) => Promise<void>;

type CreatePageMenuProps = { createPage: CreatePage; spaceId: string };

export function CreatePageMenu({ createPage, spaceId }: CreatePageMenuProps) {
  const { t } = useTranslation();
  const store = useStore();
  const [suggestedName, setSuggestedName] = useState<string | null>(null);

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
      <Menu position="bottom-start" width="target" shadow="sm">
        <Menu.Target>
          <Button
            variant="default"
            fullWidth
            justify="space-between"
            leftSection={<IconPlus size={16} />}
            rightSection={<IconChevronDown size={14} />}
            size="compact-sm"
            mb="xs"
          >
            {t("Create new")}
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item leftSection={<IconTable size={16} />} onClick={openTable}>
            {t("Table")}
          </Menu.Item>
          <Menu.Item
            leftSection={<IconFileText size={16} />}
            onClick={() => void createPage().catch(() => {})}
          >
            {t("Document")}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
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
