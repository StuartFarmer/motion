import { useState } from "react";
import {
  Button,
  Group,
  Modal,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";

export function TableDetailsForm({
  mode,
  save,
  initialName,
  initialDescription = null,
  readOnly = false,
  close,
}: {
  mode: "create" | "edit";
  save: (name: string, description: string) => Promise<void>;
  initialName: string;
  initialDescription?: string | null;
  readOnly?: boolean;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || pending || readOnly) return;
    setPending(true);
    setError("");
    try {
      await save(name.trim(), description ?? "");
      close();
    } catch (error) {
      if (mode === "edit")
        setError(
          error instanceof Error
            ? error.message
            : t("Could not save table details"),
        );
      setPending(false);
    }
  }

  return (
    <Modal
      opened
      onClose={close}
      title={t(mode === "create" ? "Create table" : "Table settings")}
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
            readOnly={readOnly}
            disabled={pending}
            onFocus={(event) => {
              if (name === initialName) event.currentTarget.select();
            }}
            data-autofocus
          />
          {description !== null && (
            <Textarea
              label={t("Description")}
              value={description}
              onChange={(event) => setDescription(event.currentTarget.value)}
              disabled={pending}
              autoFocus={mode === "create"}
              rows={3}
              readOnly={readOnly}
            />
          )}
          {readOnly && (
            <Text size="sm" role="status">
              {t("Switch to edit mode to change table details.")}
            </Text>
          )}
          {error && (
            <Text role="alert" c="red" size="sm">
              {error}
            </Text>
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
              <Button
                type="submit"
                disabled={!name.trim() || readOnly}
                loading={pending}
              >
                {t(mode === "create" ? "Create table" : "Save")}
              </Button>
            </Group>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
