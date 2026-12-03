import {
  Group,
  Box,
  Button,
  TextInput,
  Stack,
  Textarea,
  Text,
  NativeSelect,
} from "@mantine/core";
import React, { useEffect } from "react";
import { useForm } from "@mantine/form";
import { zod4Resolver } from "mantine-form-zod-resolver";
import { z } from "zod/v4";
import { useNavigate } from "react-router-dom";
import { useCreateSpaceMutation } from "@/features/space/queries/space-query.ts";
import { computeSpaceSlug } from "@/lib";
import { getSpaceUrl } from "@/lib/config.ts";
import { useTranslation } from "react-i18next";
import EmojiPicker from "@/components/ui/emoji-picker";
import { IconFolders } from "@tabler/icons-react";
import { Project } from "@/features/project/project-query";

const formSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(
      /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/,
      "Space slug must start with a letter or number and may contain hyphens and underscores",
    ),
  description: z.string().max(500),
  projectId: z.string().min(1),
  icon: z.string(),
  access: z.enum(["project", "restricted"]),
});
type FormValues = z.infer<typeof formSchema>;

export function CreateSpaceForm({
  projects,
  onCreated,
}: {
  projects: Project[];
  onCreated?: () => void;
}) {
  const { t } = useTranslation();
  const createSpaceMutation = useCreateSpaceMutation();
  const navigate = useNavigate();

  const form = useForm<FormValues>({
    validate: zod4Resolver(formSchema),
    validateInputOnChange: ["slug"],
    initialValues: {
      name: "",
      slug: "",
      description: "",
      projectId: projects[0]?.id ?? "",
      icon: "",
      access: "project",
    },
  });

  useEffect(() => {
    const name = form.values.name;
    const words = name.trim().split(/\s+/);

    // Check if the last character is a space or if the last word is a single character (indicating it's in progress)
    const lastChar = name[name.length - 1];
    const lastWordIsIncomplete =
      words.length > 1 && words[words.length - 1].length === 1;

    if (lastChar !== " " || lastWordIsIncomplete) {
      const slug = computeSpaceSlug(name);
      form.setFieldValue("slug", slug);
    }
  }, [form.values.name]);

  const handleSubmit = (data: FormValues) => {
    createSpaceMutation.mutate(
      {
        name: data.name,
        slug: data.slug,
        description: data.description,
        projectId: data.projectId,
        icon: data.icon || undefined,
        inheritProjectAccess: data.access === "project",
      },
      {
        onSuccess: (space) => {
          onCreated?.();
          navigate(getSpaceUrl(space.slug));
        },
      },
    );
  };

  function handleValidationFailure(errors: Record<string, unknown>) {
    const firstInvalidId = Object.keys(errors)[0];
    if (firstInvalidId) {
      document.getElementById(firstInvalidId)?.focus();
    }
  }

  return (
    <>
      <Box maw="500" mx="auto">
        <form
          onSubmit={form.onSubmit(
            (values) => handleSubmit(values),
            handleValidationFailure,
          )}
        >
          <Text size="sm" c="dimmed" mb="sm">
            {t("* indicates required fields")}
          </Text>
          <Stack>
            <NativeSelect
              id="projectId"
              required
              label={t("Project")}
              data={projects.map((project) => ({
                value: project.id,
                label: project.name,
              }))}
              {...form.getInputProps("projectId")}
            />
            <Group gap="sm" align="end" wrap="nowrap">
              <EmojiPicker
                readOnly={false}
                icon={form.values.icon || <IconFolders size={20} />}
                onEmojiSelect={(emoji) =>
                  form.setFieldValue("icon", emoji.native)
                }
                removeEmojiAction={
                  form.values.icon
                    ? () => form.setFieldValue("icon", "")
                    : undefined
                }
                actionIconProps={{ size: "lg", variant: "default" }}
              />
              <TextInput
                withAsterisk
                id="name"
                label={t("Space name")}
                placeholder={t("e.g Product Team")}
                variant="filled"
                flex={1}
                data-autofocus
                errorProps={{ role: "alert" }}
                {...form.getInputProps("name")}
              />
            </Group>

            <TextInput
              withAsterisk
              id="slug"
              label={t("Space slug")}
              placeholder={t("e.g product")}
              variant="filled"
              errorProps={{ role: "alert" }}
              {...form.getInputProps("slug")}
            />

            <Textarea
              id="description"
              label={t("Space description")}
              placeholder={t("e.g Space for product team")}
              variant="filled"
              autosize
              minRows={2}
              maxRows={8}
              errorProps={{ role: "alert" }}
              {...form.getInputProps("description")}
            />
            <NativeSelect
              id="access"
              label={t("General access")}
              description={
                form.values.access === "project"
                  ? t(
                      "Project members inherit their project role in this space.",
                    )
                  : t(
                      "Only you can access this space until you invite someone.",
                    )
              }
              data={[
                { value: "project", label: t("Open to project") },
                { value: "restricted", label: t("Private") },
              ]}
              {...form.getInputProps("access")}
            />
          </Stack>

          <Group justify="flex-end" mt="md">
            <Button type="submit" loading={createSpaceMutation.isPending}>
              {t("Create space")}
            </Button>
          </Group>
        </form>
      </Box>
    </>
  );
}
