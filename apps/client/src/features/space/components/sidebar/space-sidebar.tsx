import {
  ActionIcon,
  Badge,
  Group,
  Text,
  Menu,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconArrowDown,
  IconArrowLeft,
  IconDots,
  IconHome,
  IconSearch,
  IconSettings,
  IconTemplate,
  IconTrash,
  IconWorld,
} from "@tabler/icons-react";
import classes from "./space-sidebar.module.css";
import React from "react";
import { lastHomeLocationAtom } from "@/features/home/atoms/home-tab-atom";
import { useAtom, useAtomValue } from "jotai";
import { useTreeMutation } from "@/features/page/tree/hooks/use-tree-mutation.ts";
import { Link, useLocation, useParams } from "react-router-dom";
import clsx from "clsx";
import { useDisclosure } from "@mantine/hooks";
import SpaceSettingsModal from "@/features/space/components/settings-modal.tsx";
import { useGetSpaceBySlugQuery } from "@/features/space/queries/space-query.ts";
import {
  getProjectUrl,
  getSpaceUrl,
  isBetaPublicSpaces,
} from "@/lib/config.ts";
import SpaceTree from "@/features/page/tree/components/space-tree.tsx";
import { useSpaceAbility } from "@/features/space/permissions/use-space-ability.ts";
import {
  SpaceCaslAction,
  SpaceCaslSubject,
} from "@/features/space/permissions/permissions.type.ts";
import PageImportModal from "@/features/page/components/page-import-modal.tsx";
import { useTranslation } from "react-i18next";
import { SidebarCreateButton } from "./sidebar-create-button";
import { ProjectNavigation } from "@/features/project/components/project-navigation";
import { mobileSidebarAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom.ts";
import { useToggleSidebar } from "@/components/layouts/global/hooks/hooks/use-toggle-sidebar.ts";
import { searchSpotlight } from "@/features/search/constants";
const TemplatePickerModal = React.lazy(
  () => import("@/ee/template/components/template-picker-modal"),
);
import { useHasFeature } from "@/ee/hooks/use-feature";
import { useUpgradeLabel } from "@/ee/hooks/use-upgrade-label";
import { Feature } from "@/ee/features";
import { ErrorBoundary } from "react-error-boundary";

export function SpaceSidebar() {
  const { t } = useTranslation();
  const location = useLocation();
  const lastHome = useAtomValue(lastHomeLocationAtom);
  const [opened, { open: openSettings, close: closeSettings }] =
    useDisclosure(false);
  const [mobileSidebarOpened] = useAtom(mobileSidebarAtom);
  const toggleMobileSidebar = useToggleSidebar(mobileSidebarAtom);

  const { spaceSlug } = useParams();
  const { data: space } = useGetSpaceBySlugQuery(spaceSlug);

  const spaceRules = space?.membership?.permissions;
  const spaceAbility = useSpaceAbility(spaceRules);
  const { handleCreate } = useTreeMutation(space?.id ?? "");

  if (!space) {
    return <></>;
  }

  const canCreate =
    !space.archivedAt &&
    spaceAbility.can(SpaceCaslAction.Create, SpaceCaslSubject.Page);
  const canManage = spaceAbility.can(
    SpaceCaslAction.Manage,
    SpaceCaslSubject.Page,
  );
  async function createRootPage(details?: Parameters<typeof handleCreate>[1]) {
    await handleCreate(null, details);
    if (mobileSidebarOpened) toggleMobileSidebar();
  }

  return (
    <>
      <div className={classes.navbar}>
        <div
          className={classes.section}
          style={{
            border: "none",
            marginTop: 2,
            marginBottom: 3,
          }}
        >
          <Link
            className={classes.menu}
            to={space.projectId ? getProjectUrl(space.projectId) : lastHome}
            onClick={() => {
              if (mobileSidebarOpened) toggleMobileSidebar();
            }}
          >
            <span className={classes.menuItemInner}>
              <IconArrowLeft className={classes.menuItemIcon} size={18} />
              {space.projectId ? t("Back to project") : t("Back to Home")}
            </span>
          </Link>
          {space.projectId && !space.archivedAt ? (
            <ProjectNavigation
              scope="space"
              currentSpace={space}
              onSpaceSettings={openSettings}
            />
          ) : (
            <Group gap="xs" px="xs" wrap="nowrap">
              <Text fw={600} size="sm" truncate>
                {space.name}
              </Text>
              {space.archivedAt && (
                <Badge size="xs" color="gray">
                  {t("Archived")}
                </Badge>
              )}
              {isBetaPublicSpaces() && space.isPublished && (
                <IconWorld size={14} aria-label={t("This space is public")} />
              )}
            </Group>
          )}
        </div>

        <div className={classes.section}>
          <div className={classes.menuItems}>
            <UnstyledButton
              component={Link}
              to={getSpaceUrl(spaceSlug)}
              className={clsx(
                classes.menu,
                location.pathname.toLowerCase() === getSpaceUrl(spaceSlug)
                  ? classes.activeButton
                  : "",
              )}
            >
              <div className={classes.menuItemInner}>
                <IconHome
                  size={18}
                  className={classes.menuItemIcon}
                  stroke={2}
                />
                <span>{space.homePage ? t("Home") : t("Overview")}</span>
              </div>
            </UnstyledButton>

            <UnstyledButton
              className={classes.menu}
              onClick={searchSpotlight.open}
            >
              <div className={classes.menuItemInner}>
                <IconSearch
                  size={18}
                  className={classes.menuItemIcon}
                  stroke={2}
                />
                <span>{t("Search")}</span>
              </div>
            </UnstyledButton>

            {(!space.projectId || !!space.archivedAt) && (
              <UnstyledButton className={classes.menu} onClick={openSettings}>
                <div className={classes.menuItemInner}>
                  <IconSettings
                    size={18}
                    className={classes.menuItemIcon}
                    stroke={2}
                  />
                  <span>{t("Space settings")}</span>
                </div>
              </UnstyledButton>
            )}
          </div>
        </div>

        <SpaceTree
          key={space.id}
          spaceId={space.id}
          readOnly={!!space.archivedAt || !canManage}
          pageActions={
            <>
              {canManage && (
                <PagesMenu spaceId={space.id} canCreate={canCreate} />
              )}
              {canCreate && (
                <SidebarCreateButton
                  kind="page"
                  spaceId={space.id}
                  createPage={createRootPage}
                />
              )}
            </>
          }
          tableActions={
            canCreate && (
              <SidebarCreateButton
                kind="table"
                spaceId={space.id}
                createPage={createRootPage}
              />
            )
          }
        />
      </div>

      <SpaceSettingsModal
        opened={opened}
        onClose={closeSettings}
        spaceId={space?.slug}
        initialTab="general"
      />
    </>
  );
}

function PagesMenu({
  spaceId,
  canCreate,
}: {
  spaceId: string;
  canCreate: boolean;
}) {
  const { t } = useTranslation();
  const { spaceSlug } = useParams();
  const [importOpened, { open: openImportModal, close: closeImportModal }] =
    useDisclosure(false);
  const [templateOpened, { open: openTemplate, close: closeTemplate }] =
    useDisclosure(false);
  const hasTemplates = useHasFeature(Feature.TEMPLATES);
  const upgradeLabel = useUpgradeLabel();
  return (
    <>
      <Menu width={200} shadow="md" withArrow>
        <Menu.Target>
          <Tooltip label={t("Pages menu")} withArrow>
            <ActionIcon
              variant="default"
              size={18}
              aria-label={t("Pages menu")}
            >
              <IconDots />
            </ActionIcon>
          </Tooltip>
        </Menu.Target>
        <Menu.Dropdown>
          {canCreate && (
            <>
              <Tooltip
                label={upgradeLabel}
                disabled={hasTemplates}
                position="right"
                withArrow
              >
                <Menu.Item
                  onClick={hasTemplates ? openTemplate : undefined}
                  data-disabled={!hasTemplates || undefined}
                  aria-disabled={!hasTemplates || undefined}
                  leftSection={<IconTemplate size={16} />}
                >
                  {t("Templates")}
                </Menu.Item>
              </Tooltip>
              <Menu.Item
                onClick={openImportModal}
                leftSection={<IconArrowDown size={16} />}
              >
                {t("Import pages")}
              </Menu.Item>
            </>
          )}
          <Menu.Item
            component={Link}
            to={`/s/${spaceSlug}/trash`}
            leftSection={<IconTrash size={16} />}
          >
            {t("Trash")}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      {canCreate && (
        <PageImportModal
          spaceId={spaceId}
          open={importOpened}
          onClose={closeImportModal}
        />
      )}
      {hasTemplates && templateOpened && (
        <ErrorBoundary fallbackRender={() => null}>
          <React.Suspense fallback={null}>
            <TemplatePickerModal
              opened
              onClose={closeTemplate}
              initialSpaceId={spaceId}
            />
          </React.Suspense>
        </ErrorBoundary>
      )}
    </>
  );
}
