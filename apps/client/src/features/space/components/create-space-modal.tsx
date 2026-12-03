import { Button, Divider, Modal } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { CreateSpaceForm } from "@/features/space/components/create-space-form.tsx";
import { useTranslation } from "react-i18next";
import { useProjects } from "@/features/project/project-query";

export default function CreateSpaceModal({
  projectId,
}: {
  projectId?: string;
}) {
  const { t } = useTranslation();
  const [opened, { open, close }] = useDisclosure(false);
  const { data } = useProjects();
  const projects =
    data?.filter(
      (project) =>
        project.canManage && (!projectId || project.id === projectId),
    ) ?? [];
  if (!projects.length) return null;

  return (
    <>
      <Button onClick={open}>{t("Create space")}</Button>

      <Modal
        opened={opened}
        onClose={close}
        title={t("Create space")}
        closeButtonProps={{ "aria-label": t("Close") }}
      >
        <Divider size="xs" mb="xs" />
        <CreateSpaceForm projects={projects} />
      </Modal>
    </>
  );
}
