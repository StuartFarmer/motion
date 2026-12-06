import {
  ActionIcon,
  Badge,
  Box,
  Tooltip,
  useMantineTheme,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import {
  IconChevronLeft,
  IconFolder,
  IconLayoutGrid,
  IconWorld,
} from "@tabler/icons-react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useAtom, useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { useGetSpaceBySlugQuery } from "@/features/space/queries/space-query";
import { useProjects } from "@/features/project/project-query";
import { SpaceAvatar } from "@/features/space/components/space-avatar";
import { getProjectUrl, isBetaPublicSpaces } from "@/lib/config";
import {
  homeSectionPaths,
  lastHomeLocationAtom,
} from "@/features/home/atoms/home-tab-atom";
import SidebarToggle from "@/components/ui/sidebar-toggle-button";
import {
  desktopSidebarAtom,
  mobileSidebarAtom,
} from "./hooks/atoms/sidebar-atom";
import TopMenu from "./top-menu";

export function HeaderNavigation() {
  const { t } = useTranslation();
  const { projectId, spaceSlug } = useParams();
  const { pathname } = useLocation();
  const { data: projects } = useProjects(!!projectId);
  const { data: space, isPending: spacePending } =
    useGetSpaceBySlugQuery(spaceSlug);
  const home = useAtomValue(lastHomeLocationAtom);
  const [mobileOpened, setMobileOpened] = useAtom(mobileSidebarAtom);
  const [desktopOpened, setDesktopOpened] = useAtom(desktopSidebarAtom);
  const theme = useMantineTheme();
  const desktop = useMediaQuery(`(min-width: ${theme.breakpoints.sm})`);
  const sidebarOpened = desktop ? desktopOpened : mobileOpened;
  const toggleSidebar = () => {
    if (desktop) setDesktopOpened(!desktopOpened);
    else setMobileOpened(!mobileOpened);
  };

  const sidebar = { opened: sidebarOpened, toggle: toggleSidebar };
  if (homeSectionPaths.includes(pathname)) {
    return (
      <>
        <Box w={28} aria-hidden style={{ flexShrink: 0 }} />
        <TopMenu sidebar={sidebar} />
      </>
    );
  }
  if (!projectId && !spaceSlug) {
    return (
      <>
        <Tooltip label={t("Sidebar toggle")}>
          <SidebarToggle
            aria-label={t("Sidebar toggle")}
            opened={sidebarOpened}
            onClick={toggleSidebar}
            size="sm"
          />
        </Tooltip>
        <TopMenu />
      </>
    );
  }

  const project = projects?.find((item) => item.id === projectId);
  const backLabel = space?.projectId ? t("Back to project") : t("Back to Home");
  const waitingForParent = !!spaceSlug && spacePending;
  return (
    <>
      <ActionIcon
        component={Link}
        to={space?.projectId ? getProjectUrl(space.projectId) : home}
        size={28}
        variant="subtle"
        color="gray"
        aria-label={backLabel}
        title={backLabel}
        aria-disabled={waitingForParent || undefined}
        tabIndex={waitingForParent ? -1 : undefined}
        onClick={(event) => {
          if (waitingForParent) event.preventDefault();
          else setMobileOpened(false);
        }}
      >
        <IconChevronLeft size={18} />
      </ActionIcon>
      <TopMenu
        scope={{
          name: spaceSlug
            ? (space?.name ?? t("Space"))
            : (project?.name ?? t("Project")),
          icon: spaceSlug ? (
            space ? (
              <SpaceAvatar {...space} />
            ) : (
              <IconLayoutGrid size={18} aria-hidden />
            )
          ) : (
            project?.icon || <IconFolder size={18} aria-hidden />
          ),
          status: space && (
            <>
              {space.archivedAt && (
                <Badge size="xs" color="gray">
                  {t("Archived")}
                </Badge>
              )}
              {isBetaPublicSpaces() && space.isPublished && (
                <IconWorld size={14} aria-label={t("This space is public")} />
              )}
            </>
          ),
        }}
        sidebar={sidebar}
      />
    </>
  );
}
