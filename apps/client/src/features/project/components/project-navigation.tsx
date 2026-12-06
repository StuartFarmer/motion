import { useEffect, useState } from "react";
import { Alert, Modal, UnstyledButton } from "@mantine/core";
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
import { useProjects } from "../project-query";
import type { ISpace } from "@/features/space/types/space.types";

type Dialog = "create-project" | "create-space" | "project-access" | "invite";

export function ProjectNavigation({
  currentSpace,
  onSpaceSettings,
}: {
  currentSpace?: Pick<ISpace, "id" | "projectId">;
  onSpaceSettings?: () => void;
}) {
  const { t } = useTranslation();
  const { canCreateProjects } = useUserRole();
  const navigate = useNavigate();
  const { projectId: routeProjectId } = useParams();
  const projects = useProjects();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const setMobileOpened = useSetAtom(mobileSidebarAtom);
  const projectId = currentSpace ? currentSpace.projectId : routeProjectId;
  const project = projects.data?.find((item) => item.id === projectId);
  const space = project?.spaces.find((item) => item.id === currentSpace?.id);
  useEffect(() => {
    setDialog(null);
  }, [project?.id, currentSpace?.id]);
  if (!projectId && (currentSpace || !canCreateProjects)) return null;

  const canInvite = currentSpace ? space?.role === "admin" : project?.canManage;
  const openSettings = currentSpace
    ? space && onSpaceSettings
    : project?.canManage && (() => setDialog("project-access"));
  const name = currentSpace
    ? (space?.name ?? t("Spaces"))
    : (project?.name ?? t("Projects"));

  function viewProject(id: string) {
    setDialog(null);
    setMobileOpened(false);
    navigate(getProjectUrl(id));
  }

  if (projects.isError) {
    return (
      <Alert color="red" my="xs">
        {getApiErrorMessage(projects.error, t("Could not load projects"))}
      </Alert>
    );
  }
  if (
    projects.isPending ||
    (currentSpace ? !project : !projects.data.length && !canCreateProjects)
  )
    return null;

  return (
    <>
      {!projectId && canCreateProjects && (
        <UnstyledButton
          className={classes.link}
          w="100%"
          onClick={() => setDialog("create-project")}
        >
          <IconPlus className={classes.linkIcon} /> {t("Create project")}
        </UnstyledButton>
      )}
      {!currentSpace && project?.canManage && (
        <UnstyledButton
          className={classes.link}
          w="100%"
          onClick={() => setDialog("create-space")}
        >
          <IconPlus className={classes.linkIcon} /> {t("Create space")}
        </UnstyledButton>
      )}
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
            dialog === "create-project"
              ? t("Create project")
              : dialog === "create-space"
                ? t("Create space")
                : dialog === "invite"
                  ? t("Invite to {{name}}", { name })
                  : t("Manage access to {{name}}", { name: project?.name })
          }
        >
          {dialog === "create-project" && canCreateProjects && (
            <CreateProjectForm onCreated={viewProject} />
          )}
          {dialog === "create-space" && project?.canManage && (
            <CreateSpaceForm
              projects={[project]}
              onCreated={() => setDialog(null)}
            />
          )}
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
