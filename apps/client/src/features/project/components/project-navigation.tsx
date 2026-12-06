import { useEffect, useState } from "react";
import {
  ActionIcon,
  Alert,
  Modal,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { IconPlus, IconSettings, IconUsers } from "@tabler/icons-react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSetAtom } from "jotai";
import { mobileSidebarAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom";
import useUserRole from "@/hooks/use-user-role";
import { ScopedInviteForm } from "./scoped-invite";
import classes from "@/components/layouts/global/global-sidebar.module.css";
import { getProjectUrl } from "@/lib/config";
import { getApiErrorMessage } from "@/lib/api-error";
import { CreateSpaceForm } from "@/features/space/components/create-space-form";
import { ProjectAccess } from "./project-access";
import { CreateProjectForm } from "./create-project-form";
import { type Project, useProjects } from "../project-query";
import type { ISpace } from "@/features/space/types/space.types";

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

export function ProjectNavigation({
  currentSpace,
  onSpaceSettings,
}: {
  currentSpace?: Pick<ISpace, "id" | "projectId">;
  onSpaceSettings?: () => void;
}) {
  const { t } = useTranslation();
  const { projectId: routeProjectId } = useParams();
  const projects = useProjects();
  const [dialog, setDialog] = useState<"project-access" | "invite" | null>(
    null,
  );
  const projectId = currentSpace ? currentSpace.projectId : routeProjectId;
  const project = projects.data?.find((item) => item.id === projectId);
  const space = project?.spaces.find((item) => item.id === currentSpace?.id);
  useEffect(() => {
    setDialog(null);
  }, [project?.id, currentSpace?.id]);
  if (!projectId) return null;

  const canInvite = currentSpace ? space?.role === "admin" : project?.canManage;
  const openSettings = currentSpace
    ? space && onSpaceSettings
    : project?.canManage && (() => setDialog("project-access"));
  const name = currentSpace
    ? (space?.name ?? t("Spaces"))
    : (project?.name ?? t("Projects"));

  if (projects.isError) {
    return (
      <Alert color="red" my="xs">
        {getApiErrorMessage(projects.error, t("Could not load projects"))}
      </Alert>
    );
  }
  if (!project) return null;

  return (
    <>
      {openSettings && (
        <UnstyledButton
          className={classes.link}
          w="100%"
          onClick={openSettings}
        >
          <IconSettings className={classes.linkIcon} />{" "}
          {t(currentSpace ? "Space settings" : "Project settings")}
        </UnstyledButton>
      )}
      {canInvite && (
        <UnstyledButton
          className={classes.link}
          w="100%"
          onClick={() => setDialog("invite")}
        >
          <IconUsers className={classes.linkIcon} /> {t("Invite members")}
        </UnstyledButton>
      )}
      {dialog && (
        <Modal
          opened
          onClose={() => setDialog(null)}
          centered
          title={
            dialog === "invite"
              ? t("Invite to {{name}}", { name })
              : t("Manage access to {{name}}", { name: project?.name })
          }
        >
          {dialog === "project-access" && project?.canManage && (
            <ProjectAccess project={project} />
          )}
          {dialog === "invite" && canInvite && (
            <ScopedInviteForm
              projectId={project.id}
              projectName={project.name}
              spaceId={space?.id}
              spaceName={space?.name}
              canInviteToProject={!currentSpace && project.canManage}
              onClose={() => setDialog(null)}
            />
          )}
        </Modal>
      )}
    </>
  );
}
