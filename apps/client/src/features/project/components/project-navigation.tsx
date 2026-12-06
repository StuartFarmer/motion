import { useState } from "react";
import { ActionIcon, Modal, Tooltip } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSetAtom } from "jotai";
import { mobileSidebarAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom";
import useUserRole from "@/hooks/use-user-role";
import { getProjectUrl } from "@/lib/config";
import { CreateSpaceForm } from "@/features/space/components/create-space-form";
import { CreateProjectForm } from "./create-project-form";
import type { Project } from "../project-query";

export function CreateLevelButton({ project }: { project?: Project }) {
  const { t } = useTranslation();
  const { canCreateProjects } = useUserRole();
  const [opened, setOpened] = useState(false);
  const navigate = useNavigate();
  const setMobileOpened = useSetAtom(mobileSidebarAtom);
  if (!(project ? project.canManage : canCreateProjects)) return null;
  const label = t(project ? "Create space" : "Create project");
  return (
    <>
      <Tooltip label={label} withArrow position="right">
        <ActionIcon
          variant="default"
          size={18}
          aria-label={label}
          aria-haspopup="dialog"
          onClick={() => setOpened(true)}
        >
          <IconPlus />
        </ActionIcon>
      </Tooltip>
      {opened && (
        <Modal opened onClose={() => setOpened(false)} centered title={label}>
          {project ? (
            <CreateSpaceForm
              projects={[project]}
              onCreated={() => setOpened(false)}
            />
          ) : (
            <CreateProjectForm
              onCreated={(id) => {
                setOpened(false);
                setMobileOpened(false);
                navigate(getProjectUrl(id));
              }}
            />
          )}
        </Modal>
      )}
    </>
  );
}
