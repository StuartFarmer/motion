import { useState } from "react";
import { Button, Group, Stack, Textarea, TextInput } from "@mantine/core";
import { IconFolder } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import EmojiPicker from "@/components/ui/emoji-picker";
import api from "@/lib/api-client";
import { Project, useProjectMutation } from "../project-query";

export function CreateProjectForm({
  onCreated,
}: {
  onCreated: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("");
  const [description, setDescription] = useState("");
  const create = useProjectMutation(
    async () =>
      (
        await api.post<Project>("/projects/create", {
          name: name.trim(),
          icon: icon || undefined,
          description: description.trim() || undefined,
        })
      ).data,
  );

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim())
          create.mutate(undefined, {
            onSuccess: (project) => onCreated(project.id),
          });
      }}
    >
      <Stack>
        <Group align="end" wrap="nowrap">
          <EmojiPicker
            readOnly={false}
            icon={icon || <IconFolder size={20} />}
            onEmojiSelect={(emoji) => setIcon(emoji.native)}
            removeEmojiAction={icon ? () => setIcon("") : undefined}
            actionIconProps={{ size: "lg", variant: "default" }}
          />
          <TextInput
            label={t("Project name")}
            required
            maxLength={100}
            data-autofocus
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            flex={1}
          />
        </Group>
        <Textarea
          label={t("Description")}
          maxLength={500}
          autosize
          minRows={2}
          value={description}
          onChange={(e) => setDescription(e.currentTarget.value)}
        />
        <Group justify="flex-end">
          <Button
            type="submit"
            disabled={!name.trim()}
            loading={create.isPending}
          >
            {t("Create project")}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
