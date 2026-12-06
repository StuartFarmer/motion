import { useEffect } from "react";
import {
  Group,
  ScrollArea,
  Text,
  Divider,
  UnstyledButton,
  Tooltip,
} from "@mantine/core";
import {
  IconFolder,
  IconHome,
  IconStar,
  IconLayoutGrid,
  IconSettings,
  IconUserPlus,
  IconTemplate,
} from "@tabler/icons-react";
import { Link, useLocation, useParams } from "react-router-dom";
import classes from "./global-sidebar.module.css";
import { useTranslation } from "react-i18next";
import { useAtom } from "jotai";
import { mobileSidebarAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom";
import { useToggleSidebar } from "@/components/layouts/global/hooks/hooks/use-toggle-sidebar";
import { prefetchFavorites } from "@/features/favorite/queries/favorite-query";
import {
  prefetchSpace,
  prefetchSpacesPage,
} from "@/features/space/queries/space-query";
import { useSpaceDestination } from "@/features/space/last-space-page";
import { SpaceAvatar } from "@/features/space/components/space-avatar";
import { getApiErrorMessage } from "@/lib/api-error";
import { useProjects } from "@/features/project/project-query";
import { getProjectUrl } from "@/lib/config";
import { lastHomeLocationAtom } from "@/features/home/atoms/home-tab-atom";
import { prefetchTemplates } from "@/ee/template/queries/template-query";
import WorkspaceInviteModal from "@/features/workspace/components/members/components/workspace-invite-modal";
import { useHasFeature } from "@/ee/hooks/use-feature";
import { Feature } from "@/ee/features";
import { useUpgradeLabel } from "@/ee/hooks/use-upgrade-label";
import { SidebarLevelHeading } from "./sidebar-level-heading";
import {
  CreateLevelButton,
  ProjectNavigation,
} from "@/features/project/components/project-navigation";

export default function GlobalSidebar() {
  const spaceDestination = useSpaceDestination();
  const { t } = useTranslation();
  const location = useLocation();
  const { projectId } = useParams();
  const projects = useProjects();
  const project = projects.data?.find((item) => item.id === projectId);
  const [home, setHome] = useAtom(lastHomeLocationAtom);
  const active = location.pathname;
  const [mobileSidebarOpened] = useAtom(mobileSidebarAtom);
  const toggleMobileSidebar = useToggleSidebar(mobileSidebarAtom);
  const hasTemplates = useHasFeature(Feature.TEMPLATES);
  const upgradeLabel = useUpgradeLabel();
  const mainNavItems = [
    { label: "Home", icon: IconHome, path: "/home" },
    {
      label: "Favorites",
      icon: IconStar,
      path: "/favorites",
      prefetch: () => prefetchFavorites("page"),
    },
    {
      label: "Spaces",
      icon: IconLayoutGrid,
      path: "/spaces",
      prefetch: () => prefetchSpacesPage(),
    },
    {
      label: "Templates",
      icon: IconTemplate,
      path: "/templates",
      disabled: !hasTemplates,
      prefetch: () => prefetchTemplates(),
    },
  ];
  useEffect(() => {
    if (
      active === "/home" &&
      new URLSearchParams(location.search).has("project")
    )
      return;
    if (
      !projectId &&
      ["/home", "/favorites", "/spaces", "/templates", "/search"].includes(
        active,
      )
    ) {
      setHome(active + location.search + location.hash);
    }
  }, [projectId, active, location.search, location.hash, setHome]);

  const handleNavClick = () => {
    if (mobileSidebarOpened) {
      toggleMobileSidebar();
    }
  };

  return (
    <div className={classes.navbar}>
      <ScrollArea w="100%" style={{ flex: 1 }}>
        {projectId ? (
          <div className={classes.section}>
            <SidebarLevelHeading
              to={home}
              backLabel={t("Back to Home")}
              icon={project?.icon || <IconFolder size={18} aria-hidden />}
              title={project?.name ?? t("Project")}
            />
          </div>
        ) : (
          <div className={classes.section}>
            {mainNavItems.map((item) =>
              item.disabled ? (
                <Tooltip
                  key={item.label}
                  label={upgradeLabel}
                  position="right"
                  withArrow
                >
                  <UnstyledButton
                    className={classes.link}
                    data-disabled
                    aria-disabled="true"
                    tabIndex={-1}
                  >
                    <item.icon className={classes.linkIcon} stroke={2} />
                    <span>{t(item.label)}</span>
                  </UnstyledButton>
                </Tooltip>
              ) : (
                <Link
                  key={item.label}
                  className={classes.link}
                  data-active={active === item.path || undefined}
                  aria-current={active === item.path ? "page" : undefined}
                  to={item.path}
                  onClick={handleNavClick}
                  onMouseEnter={item.prefetch}
                >
                  <item.icon className={classes.linkIcon} stroke={2} />
                  <span>{t(item.label)}</span>
                </Link>
              ),
            )}
          </div>
        )}
        <Divider my="xs" />
        <section
          className={classes.section}
          aria-label={t(projectId ? "Spaces" : "Projects")}
        >
          <Group className={classes.sectionHeader} justify="space-between">
            <Text component="h2" size="xs" fw={500} c="dimmed">
              {t(projectId ? "Spaces" : "Projects")}
            </Text>
            {projects.isSuccess && (!projectId || project) && (
              <CreateLevelButton key={projectId ?? "home"} project={project} />
            )}
          </Group>
          {projects.isPending ? (
            <Text size="xs" c="dimmed">
              {t("Loading…")}
            </Text>
          ) : projects.isError ? (
            <Text role="alert" size="xs" c="red">
              {getApiErrorMessage(projects.error, t("Could not load projects"))}
            </Text>
          ) : projectId ? (
            project ? (
              <>
                {project.spaces.map((space) => (
                  <Link
                    key={space.id}
                    className={classes.spaceItem}
                    to={spaceDestination(space)}
                    onClick={handleNavClick}
                    onMouseEnter={() => prefetchSpace(space.slug, space.id)}
                  >
                    <SpaceAvatar {...space} />
                    <Text size="sm" truncate>
                      {space.name}
                    </Text>
                  </Link>
                ))}
                {!project.spaces.length && (
                  <Text size="xs" c="dimmed">
                    {t("No spaces yet")}
                  </Text>
                )}
                <ProjectNavigation />
              </>
            ) : (
              <Text size="xs" c="dimmed">
                {t("Project unavailable")}
              </Text>
            )
          ) : (
            <>
              {projects.data.map((item) => (
                <Link
                  key={item.id}
                  className={classes.spaceItem}
                  to={getProjectUrl(item.id)}
                  onClick={handleNavClick}
                >
                  {item.icon || <IconFolder size={18} />}
                  <Text size="sm" truncate>
                    {item.name}
                  </Text>
                </Link>
              ))}
              {!projects.data.length && (
                <Text size="xs" c="dimmed">
                  {t("No projects yet")}
                </Text>
              )}
            </>
          )}
        </section>
      </ScrollArea>

      {!projectId && (
        <div className={classes.bottomSection}>
          <WorkspaceInviteModal
            renderTrigger={(open) => (
              <UnstyledButton className={classes.link} onClick={open}>
                <IconUserPlus className={classes.linkIcon} stroke={2} />
                <span>{t("Invite People")}</span>
              </UnstyledButton>
            )}
          />
          <Link
            className={classes.link}
            data-active={active.startsWith("/settings") || undefined}
            aria-current={active.startsWith("/settings") ? "page" : undefined}
            to="/settings/account/profile"
            onClick={handleNavClick}
          >
            <IconSettings className={classes.linkIcon} stroke={2} />
            <span>{t("Settings")}</span>
          </Link>
        </div>
      )}
    </div>
  );
}
