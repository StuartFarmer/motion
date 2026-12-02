import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Group,
  Menu,
  Modal,
  ScrollArea,
  Text,
  UnstyledButton,
} from "@mantine/core";
import {
  IconCheck,
  IconChevronDown,
  IconFolder,
  IconFolders,
  IconLock,
  IconLogout,
  IconPlus,
  IconSettings,
  IconUsers,
} from "@tabler/icons-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { atom, useAtom, useAtomValue } from "jotai";
import { mobileSidebarAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom";
import { useToggleSidebar } from "@/components/layouts/global/hooks/hooks/use-toggle-sidebar";
import useUserRole from "@/hooks/use-user-role";
import { userAtom } from "@/features/user/atoms/current-user-atom";
import { formatMemberCount } from "@/lib";
import useAuth from "@/features/auth/hooks/use-auth";
import { ScopedInviteForm } from "./scoped-invite";
import classes from "./project-navigation.module.css";
import { getSpaceUrl } from "@/lib/config";
import { getApiErrorMessage } from "@/lib/api-error";
import { CreateSpaceForm } from "@/features/space/components/create-space-form";
import { SpaceAvatar } from "@/features/space/components/space-avatar";
import { ProjectAccess } from "./project-access";
import { CreateProjectForm } from "./create-project-form";
import { useProjects } from "../project-query";

type Dialog = "create-project" | "create-space" | "project-access" | "invite";

const activeProjectId = atom("");

export function ProjectNavigation({
  spaceId,
  memberCount,
  onSpaceSettings,
}: {
  spaceId?: string;
  memberCount?: number;
  onSpaceSettings?: () => void;
}) {
  const { t } = useTranslation();
  const { canCreateProjects } = useUserRole();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const projects = useProjects();
  const [lastProjectId, setLastProjectId] = useAtom(activeProjectId);
  const user = useAtomValue(userAtom);
  const { logout } = useAuth();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const mobileOpened = useAtomValue(mobileSidebarAtom);
  const toggleMobile = useToggleSidebar(mobileSidebarAtom);
  const project = spaceId
    ? projects.data?.find((item) =>
        item.spaces.some((space) => space.id === spaceId),
      )
    : (projects.data?.find(
        (item) => item.id === (params.get("project") ?? lastProjectId),
      ) ?? projects.data?.[0]);
  useEffect(() => {
    if (project?.id) setLastProjectId(project.id);
    setDialog(null);
  }, [project?.id, spaceId, setLastProjectId]);
  const space = project?.spaces.find((item) => item.id === spaceId);
  const canInvite = space ? space.role === "admin" : project?.canManage;
  const name = space?.name ?? project?.name ?? t("Projects");

  function viewProject(id: string) {
    setDialog(null);
    navigate("/home?project=" + encodeURIComponent(id));
  }

  if (projects.isError) {
    return (
      <Alert color="red" my="xs">
        {getApiErrorMessage(projects.error, t("Could not load projects"))}
      </Alert>
    );
  }
  if (projects.isPending || (!project && !canCreateProjects)) return null;

  const icon = space ? (
    <SpaceAvatar {...space} />
  ) : (
    project?.icon || <IconFolder size={20} aria-hidden />
  );
  return (
    <Box px={6} pb={4}>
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
            aria-label={t(space ? "Switch space" : "Switch project")}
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
                    memberCount != null && formatMemberCount(memberCount, t),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              )}
              {!space && project?.description && (
                <Text size="xs" c="dimmed" truncate>
                  {project.description}
                </Text>
              )}
            </div>
          </div>
          <Menu.Divider />
          {space && onSpaceSettings && (
            <Menu.Item
              leftSection={<IconSettings size={17} />}
              onClick={onSpaceSettings}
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
          {project?.canManage && (
            <Menu.Item
              leftSection={<IconFolders size={17} />}
              onClick={() => setDialog("project-access")}
            >
              {t("Manage project access")}
            </Menu.Item>
          )}
          {(canInvite || (space && onSpaceSettings) || project?.canManage) && (
            <Menu.Divider />
          )}
          <Menu.Label>{user?.email || t("Spaces")}</Menu.Label>
          <ScrollArea.Autosize mah="min(40dvh, 300px)">
            {project?.spaces.map((item) => (
              <Menu.Item
                key={item.id}
                component={Link}
                to={getSpaceUrl(item.slug)}
                aria-current={item.id === spaceId ? "page" : undefined}
                leftSection={<SpaceAvatar {...item} />}
                rightSection={
                  <Group gap={5}>
                    {!item.inheritProjectAccess && (
                      <IconLock size={13} aria-label={t("Restricted")} />
                    )}
                    {item.id === spaceId && <IconCheck size={16} aria-hidden />}
                  </Group>
                }
                onClick={() => {
                  if (mobileOpened) toggleMobile();
                }}
              >
                {item.name}
              </Menu.Item>
            ))}
            {project && !project.spaces.length && (
              <Menu.Label>{t("No spaces yet")}</Menu.Label>
            )}
          </ScrollArea.Autosize>
          {project?.canManage && (
            <Menu.Item
              c="blue"
              leftSection={<IconPlus size={17} />}
              onClick={() => setDialog("create-space")}
            >
              {t("Create space")}
            </Menu.Item>
          )}
          {projects.data?.length > 1 && (
            <>
              <Menu.Divider />
              <Menu.Label>{t("Projects")}</Menu.Label>
              <ScrollArea.Autosize mah="30dvh">
                {projects.data.map((item) => (
                  <Menu.Item
                    key={item.id}
                    onClick={() => viewProject(item.id)}
                    leftSection={item.icon || <IconFolder size={16} />}
                    rightSection={
                      item.id === project?.id && (
                        <IconCheck size={15} aria-hidden />
                      )
                    }
                  >
                    {item.name}
                  </Menu.Item>
                ))}
              </ScrollArea.Autosize>
            </>
          )}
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
        </Menu.Dropdown>
      </Menu>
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
              canInviteToProject={project.canManage}
              onClose={() => setDialog(null)}
            />
          )}
        </Modal>
      )}
    </Box>
  );
}
