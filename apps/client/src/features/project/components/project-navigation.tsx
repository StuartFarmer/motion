import { useEffect, useState } from "react";
import {
  ActionIcon,
  Alert,
  Box,
  Button,
  Group,
  Menu,
  Modal,
  NavLink,
  ScrollArea,
  Text,
} from "@mantine/core";
import {
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconFolder,
  IconLock,
  IconPlus,
  IconUsers,
} from "@tabler/icons-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { atom, useAtom, useAtomValue } from "jotai";
import { mobileSidebarAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom";
import { useToggleSidebar } from "@/components/layouts/global/hooks/hooks/use-toggle-sidebar";
import useUserRole from "@/hooks/use-user-role";
import { getSpaceUrl } from "@/lib/config";
import { getApiErrorMessage } from "@/lib/api-error";
import { CreateSpaceForm } from "@/features/space/components/create-space-form";
import { SpaceAvatar } from "@/features/space/components/space-avatar";
import { ProjectAccess } from "./project-access";
import { CreateProjectForm } from "./create-project-form";
import { useProjects } from "../project-query";

type Dialog =
  | { type: "create-project" | "create-space" | "project-access" }
  | { type: "space-access"; spaceId: string };

const activeProjectId = atom("");

export function ProjectNavigation({ spaceId }: { spaceId?: string }) {
  const { t } = useTranslation();
  const { canCreateProjects } = useUserRole();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const projects = useProjects();
  const [lastProjectId, setLastProjectId] = useAtom(activeProjectId);
  const [expanded, setExpanded] = useState(true);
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
  }, [project?.id, setLastProjectId]);
  const accessSpace =
    dialog?.type === "space-access"
      ? project?.spaces.find(
          (space) => space.id === dialog.spaceId && space.role === "admin",
        )
      : undefined;

  function viewProject(id: string) {
    setDialog(null);
    setExpanded(true);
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

  return (
    <Box pb="xs">
      <Menu position="bottom-start" width={260} shadow="md">
        <Menu.Target>
          <Button
            variant="subtle"
            color="gray"
            fullWidth
            justify="space-between"
            title={project?.description || undefined}
            aria-label={t("Switch project")}
            leftSection={project?.icon || <IconFolder size={20} />}
            rightSection={<IconChevronDown size={16} />}
          >
            <Text size="sm" fw={600} truncate>
              {project?.name ?? t("Projects")}
            </Text>
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>{t("Projects")}</Menu.Label>
          <ScrollArea.Autosize mah={280}>
            {projects.data?.map((item) => (
              <Menu.Item
                key={item.id}
                onClick={() => viewProject(item.id)}
                leftSection={item.icon || <IconFolder size={16} />}
                rightSection={
                  item.id === project?.id && <IconCheck size={14} />
                }
              >
                {item.name}
              </Menu.Item>
            ))}
          </ScrollArea.Autosize>
          {project?.canManage && (
            <>
              <Menu.Divider />
              <Menu.Item
                leftSection={<IconPlus size={16} />}
                onClick={() => setDialog({ type: "create-space" })}
              >
                {t("Create space")}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconUsers size={16} />}
                onClick={() => setDialog({ type: "project-access" })}
              >
                {t("Manage project access")}
              </Menu.Item>
            </>
          )}
          {canCreateProjects && (
            <>
              <Menu.Divider />
              <Menu.Item
                leftSection={<IconFolder size={16} />}
                onClick={() => setDialog({ type: "create-project" })}
              >
                {t("Create project")}
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
      {project && (
        <>
          <Group justify="space-between" gap={4} mt="xs" pr={4}>
            <Button
              variant="subtle"
              size="compact-xs"
              color="gray"
              aria-expanded={expanded}
              leftSection={
                expanded ? (
                  <IconChevronDown size={14} />
                ) : (
                  <IconChevronRight size={14} />
                )
              }
              onClick={() => setExpanded(!expanded)}
            >
              {t("Spaces")}
            </Button>
            {project.canManage && (
              <ActionIcon
                size="sm"
                variant="subtle"
                color="gray"
                aria-label={t("Create space")}
                title={t("Create space")}
                onClick={() => setDialog({ type: "create-space" })}
              >
                <IconPlus size={16} />
              </ActionIcon>
            )}
          </Group>
          {expanded && (
            <ScrollArea.Autosize mah="30vh">
              {project.spaces.length === 0 && (
                <Text size="xs" c="dimmed" p="xs">
                  {t("No spaces yet")}
                </Text>
              )}
              {project.spaces.map((space) => (
                <Group key={space.id} wrap="nowrap" gap={2}>
                  <NavLink
                    component={Link}
                    to={getSpaceUrl(space.slug)}
                    active={space.id === spaceId}
                    aria-current={space.id === spaceId ? "page" : undefined}
                    onClick={() => {
                      if (mobileOpened) toggleMobile();
                    }}
                    py={4}
                    flex={1}
                    label={
                      <Text size="sm" truncate>
                        {space.name}
                      </Text>
                    }
                    leftSection={<SpaceAvatar {...space} />}
                    rightSection={
                      !space.inheritProjectAccess && (
                        <IconLock size={13} aria-label={t("Restricted")} />
                      )
                    }
                  />
                  {space.role === "admin" && (
                    <ActionIcon
                      size="sm"
                      variant="subtle"
                      color="gray"
                      aria-label={t("Manage access to {{name}}", {
                        name: space.name,
                      })}
                      title={t("Manage access")}
                      onClick={() =>
                        setDialog({ type: "space-access", spaceId: space.id })
                      }
                    >
                      <IconUsers size={14} />
                    </ActionIcon>
                  )}
                </Group>
              ))}
            </ScrollArea.Autosize>
          )}
        </>
      )}
      {dialog && (
        <Modal
          opened
          onClose={() => setDialog(null)}
          centered
          title={
            dialog.type === "create-project"
              ? t("Create project")
              : dialog.type === "create-space"
                ? t("Create space")
                : t("Manage access to {{name}}", {
                    name: accessSpace?.name ?? project?.name,
                  })
          }
        >
          {dialog.type === "create-project" && canCreateProjects && (
            <CreateProjectForm onCreated={viewProject} />
          )}
          {dialog.type === "create-space" && project?.canManage && (
            <CreateSpaceForm
              projects={[project]}
              onCreated={() => setDialog(null)}
            />
          )}
          {dialog.type === "project-access" && project?.canManage && (
            <ProjectAccess project={project} />
          )}
          {accessSpace && (
            <ProjectAccess project={project} space={accessSpace} />
          )}
        </Modal>
      )}
    </Box>
  );
}
