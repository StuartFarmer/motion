import { useEffect, useState } from "react";
import { Alert, Box, Menu, Modal, Text, UnstyledButton } from "@mantine/core";
import {
  IconChevronDown,
  IconFolder,
  IconLayoutGrid,
  IconLogout,
  IconPlus,
  IconSettings,
  IconUsers,
} from "@tabler/icons-react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useSetAtom } from "jotai";
import { mobileSidebarAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom";
import useUserRole from "@/hooks/use-user-role";
import { formatMemberCount } from "@/lib";
import useAuth from "@/features/auth/hooks/use-auth";
import { ScopedInviteForm } from "./scoped-invite";
import classes from "./project-navigation.module.css";
import { getProjectUrl } from "@/lib/config";
import { getApiErrorMessage } from "@/lib/api-error";
import { CreateSpaceForm } from "@/features/space/components/create-space-form";
import { SpaceAvatar } from "@/features/space/components/space-avatar";
import { ProjectAccess } from "./project-access";
import { CreateProjectForm } from "./create-project-form";
import { useProjects } from "../project-query";
import type { ISpace } from "@/features/space/types/space.types";

type Dialog = "create-project" | "create-space" | "project-access" | "invite";

export function ProjectNavigation({
  scope = "project",
  currentSpace,
  onSpaceSettings,
}: {
  scope?: "project" | "space";
  currentSpace?: Pick<ISpace, "id" | "projectId" | "memberCount">;
  onSpaceSettings?: () => void;
}) {
  const { t } = useTranslation();
  const { canCreateProjects } = useUserRole();
  const navigate = useNavigate();
  const { projectId: routeProjectId } = useParams();
  const projects = useProjects();
  const { logout } = useAuth();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const setMobileOpened = useSetAtom(mobileSidebarAtom);
  const projectId = currentSpace ? currentSpace.projectId : routeProjectId;
  const project = projects.data?.find((item) => item.id === projectId);
  const isSpaceMenu = scope === "space";
  const space = isSpaceMenu
    ? project?.spaces.find((item) => item.id === currentSpace?.id)
    : undefined;
  useEffect(() => {
    setDialog(null);
  }, [project?.id, currentSpace?.id]);
  if (!projectId && (scope === "space" || !canCreateProjects)) return null;

  const canInvite = isSpaceMenu ? space?.role === "admin" : project?.canManage;
  const openSettings = isSpaceMenu
    ? space && onSpaceSettings
    : project?.canManage && (() => setDialog("project-access"));
  const name = isSpaceMenu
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
    (isSpaceMenu ? !project : !projects.data.length && !canCreateProjects)
  )
    return null;

  const icon = isSpaceMenu ? (
    space ? (
      <SpaceAvatar {...space} />
    ) : (
      <IconLayoutGrid size={20} aria-hidden />
    )
  ) : (
    project?.icon || <IconFolder size={20} aria-hidden />
  );
  if (isSpaceMenu && !openSettings && !canInvite && !project?.canManage) {
    return (
      <Text size="sm" fw={600} truncate>
        {name}
      </Text>
    );
  }
  return (
    <Box px={isSpaceMenu ? 0 : 6} pb={isSpaceMenu ? 0 : 4} miw={0}>
      {!projectId ? (
        <UnstyledButton
          className={classes.trigger}
          onClick={() => setDialog("create-project")}
        >
          <IconPlus size={17} /> {t("Create project")}
        </UnstyledButton>
      ) : (
        <Menu
          position="bottom-start"
          width={300}
          shadow="md"
          radius="md"
          offset={4}
        >
          <Menu.Target>
            <UnstyledButton
              className={classes.trigger}
              aria-label={t(isSpaceMenu ? "Space options" : "Project options")}
            >
              {icon}
              <Text size="sm" fw={600} truncate>
                {name}
              </Text>
              <IconChevronDown size={14} aria-hidden />
            </UnstyledButton>
          </Menu.Target>
          <Menu.Dropdown className={classes.dropdown}>
            <div className={classes.identity}>
              <span className={classes.largeIcon}>
                {space ? <SpaceAvatar {...space} size={32} /> : icon}
              </span>
              <div className={classes.identityText}>
                <Text size="sm" fw={600} truncate>
                  {name}
                </Text>
                {space && (
                  <Text size="xs" c="dimmed" truncate>
                    {[
                      project.name,
                      currentSpace.memberCount != null &&
                        formatMemberCount(currentSpace.memberCount, t),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                )}
                {!isSpaceMenu && project?.description && (
                  <Text size="xs" c="dimmed" truncate>
                    {project.description}
                  </Text>
                )}
              </div>
            </div>
            <Menu.Divider />
            {openSettings && (
              <Menu.Item
                leftSection={<IconSettings size={17} />}
                onClick={openSettings}
              >
                {t("Settings")}
              </Menu.Item>
            )}
            {canInvite && (
              <Menu.Item
                leftSection={<IconUsers size={17} />}
                onClick={() => setDialog("invite")}
              >
                {t("Invite members")}
              </Menu.Item>
            )}
            {(canInvite || openSettings) && <Menu.Divider />}
            {isSpaceMenu ? (
              <>
                {project?.canManage && (
                  <Menu.Item
                    c="blue"
                    leftSection={<IconPlus size={17} />}
                    onClick={() => setDialog("create-space")}
                  >
                    {t("Create space")}
                  </Menu.Item>
                )}
              </>
            ) : (
              <>
                {canCreateProjects && (
                  <Menu.Item
                    c="blue"
                    leftSection={<IconPlus size={17} />}
                    onClick={() => setDialog("create-project")}
                  >
                    {t("Create project")}
                  </Menu.Item>
                )}
                <Menu.Divider />
                <Menu.Item
                  c="dimmed"
                  onClick={logout}
                  leftSection={<IconLogout size={16} />}
                >
                  {t("Log out")}
                </Menu.Item>
              </>
            )}
          </Menu.Dropdown>
        </Menu>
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
              canInviteToProject={!isSpaceMenu && project.canManage}
              onClose={() => setDialog(null)}
            />
          )}
        </Modal>
      )}
    </Box>
  );
}
