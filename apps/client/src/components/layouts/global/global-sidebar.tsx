import { useEffect, useState } from "react";
import { ScrollArea, Text, Divider, UnstyledButton, Tooltip, Badge } from "@mantine/core";
import {
  IconHome,
  IconStar,
  IconLayoutGrid,
  IconSettings,
  IconUserPlus,
  IconTemplate,
} from "@tabler/icons-react";
import { Link, useLocation, useMatch } from "react-router-dom";
import classes from "./global-sidebar.module.css";
import { useTranslation } from "react-i18next";
import { useAtom } from "jotai";
import { mobileSidebarAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom";
import { useToggleSidebar } from "@/components/layouts/global/hooks/hooks/use-toggle-sidebar";
import {
  prefetchFavorites,
  useFavoritesQuery,
} from "@/features/favorite/queries/favorite-query";
import {
  prefetchSpace,
  prefetchSpacesPage,
  useActiveSpacesInfiniteQuery,
} from "@/features/space/queries/space-query";
import { SpaceAvatar } from "@/features/space/components/space-avatar";
import { getApiErrorMessage } from "@/lib/api-error";
import APP_ROUTE from "@/lib/app-route";
import { prefetchTemplates } from "@/ee/template/queries/template-query";
import { getSpaceUrl } from "@/lib/config";
import WorkspaceInviteModal from "@/features/workspace/components/members/components/workspace-invite-modal";
import { CustomAvatar } from "@/components/ui/custom-avatar";
import { AvatarIconType } from "@/features/attachments/types/attachment.types";
import { useHasFeature } from "@/ee/hooks/use-feature";
import { Feature } from "@/ee/features";
import { useUpgradeLabel } from "@/ee/hooks/use-upgrade-label";
import { ProjectNavigation } from "@/features/project/components/project-navigation";

export default function GlobalSidebar() {
  const { t } = useTranslation();
  const location = useLocation();
  const isHome = useMatch(APP_ROUTE.HOME);
  const [active, setActive] = useState(location.pathname);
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
  const { data: favoriteSpacesData, isPending: isFavoritesPending } = useFavoritesQuery("space");
  const favoriteSpaces = favoriteSpacesData?.pages.flatMap((p) => p.items) ?? [];
  const sortedFavoriteSpaces = [...favoriteSpaces]
    .filter((fav) => fav.space)
    .sort((a, b) => {
      const cmp = (a.space!.name ?? "").localeCompare(b.space!.name ?? "", undefined, { sensitivity: "base" });
      return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
    });

  useEffect(() => {
    setActive(location.pathname);
  }, [location.pathname]);

  const handleNavClick = () => {
    if (mobileSidebarOpened) {
      toggleMobileSidebar();
    }
  };

  return (
    <div className={classes.navbar}>
      <ScrollArea w="100%" style={{ flex: 1 }}>
        <ProjectNavigation />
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

        {isHome && <HomeSpaces onNavigate={handleNavClick} />}
        <Divider my="xs" />
        <div className={classes.section}>
          <Text component="h2" className={classes.sectionHeader}>{t("Favorite spaces")}</Text>
          {!isFavoritesPending && sortedFavoriteSpaces.length === 0 ? (
            <Text size="xs" c="dimmed" pl="xs" py={4}>
              {t("Favorite spaces appear here")}
            </Text>
          ) : (
            <>
              {sortedFavoriteSpaces.slice(0, 10).map((fav) => (
                <Link
                  key={fav.id}
                  className={classes.spaceItem}
                  to={getSpaceUrl(fav.space!.slug)}
                  onClick={handleNavClick}
                  onMouseEnter={() =>
                    prefetchSpace(fav.space!.slug, fav.space!.id)
                  }
                >
                  <CustomAvatar
                    name={fav.space!.name}
                    avatarUrl={fav.space!.logo}
                    type={AvatarIconType.SPACE_ICON}
                    color="initials"
                    variant="filled"
                    size={20}
                  />
                  <Text size="sm" fw={500} lineClamp={1}>
                    {fav.space!.name}
                  </Text>
                  {fav.space!.archivedAt && (
                    <Badge
                      size="xs"
                      variant="light"
                      color="gray"
                      style={{ flexShrink: 0 }}
                    >
                      {t("Archived")}
                    </Badge>
                  )}
                </Link>
              ))}
              {sortedFavoriteSpaces.length > 10 && (
                <Link
                  className={classes.spaceItem}
                  to="/spaces"
                  onClick={handleNavClick}
                  onMouseEnter={() => prefetchSpacesPage()}
                >
                  <Text size="xs" c="dimmed">
                    {t("View all")}
                  </Text>
                </Link>
              )}
            </>
          )}
        </div>

      </ScrollArea>

      <div className={classes.bottomSection}>
        <WorkspaceInviteModal renderTrigger={(open) => (
          <UnstyledButton className={classes.link} onClick={open}>
            <IconUserPlus className={classes.linkIcon} stroke={2} />
            <span>{t("Invite People")}</span>
          </UnstyledButton>
        )} />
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

    </div>
  );
}

function HomeSpaces({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useTranslation();
  const spaces = useActiveSpacesInfiniteQuery();
  const items = spaces.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <Divider my="xs" />
      <section className={classes.section} aria-label={t("Spaces you belong to")}>
        <Text component="h2" className={classes.sectionHeader}>
          {t("Spaces you belong to")}
        </Text>
        {items.map((space) => (
          <Link
            key={space.id}
            className={classes.spaceItem}
            to={getSpaceUrl(space.slug)}
            onClick={onNavigate}
            onMouseEnter={() => prefetchSpace(space.slug, space.id)}
          >
            <SpaceAvatar {...space} />
            <Text size="sm" fw={500} lineClamp={1}>
              {space.name}
            </Text>
          </Link>
        ))}
        {spaces.isSuccess && items.length === 0 && (
          <Text size="xs" c="dimmed" pl="xs">
            {t("No spaces yet")}
          </Text>
        )}
        {spaces.isPending && (
          <Text size="xs" c="dimmed" pl="xs">
            {t("Loading…")}
          </Text>
        )}
        {spaces.isError && (
          <Text role="alert" size="xs" c="red" pl="xs">
            {getApiErrorMessage(spaces.error, t("Something went wrong"))}
          </Text>
        )}
        {spaces.hasNextPage && (
          <UnstyledButton
            className={classes.spaceItem}
            disabled={spaces.isFetchingNextPage}
            onClick={() => spaces.fetchNextPage()}
          >
            {t("Load more")}
          </UnstyledButton>
        )}
      </section>
    </>
  );
}
