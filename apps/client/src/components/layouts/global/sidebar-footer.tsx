import { useState } from "react";
import { Alert, Modal, UnstyledButton } from "@mantine/core";
import { IconSettings, IconUserPlus } from "@tabler/icons-react";
import { useSetAtom } from "jotai";
import { Link, useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ProjectAccess } from "@/features/project/components/project-access";
import { ScopedInviteForm } from "@/features/project/components/scoped-invite";
import { useProjects } from "@/features/project/project-query";
import SpaceSettingsModal from "@/features/space/components/settings-modal";
import { useGetSpaceBySlugQuery } from "@/features/space/queries/space-query";
import WorkspaceInviteModal from "@/features/workspace/components/members/components/workspace-invite-modal";
import { getApiErrorMessage } from "@/lib/api-error";
import APP_ROUTE from "@/lib/app-route";
import { mobileSidebarAtom } from "./hooks/atoms/sidebar-atom";
import classes from "./global-sidebar.module.css";

export function SidebarFooter() {
  const { projectId, spaceSlug } = useParams();
  // Close scoped dialogs when navigating directly to another project or space.
  return (
    <FooterActions
      key={spaceSlug ? "space/" + spaceSlug : (projectId ?? "workspace")}
      projectId={projectId}
      spaceSlug={spaceSlug}
    />
  );
}

function FooterActions({
  projectId,
  spaceSlug,
}: {
  projectId?: string;
  spaceSlug?: string;
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const closeMobile = useSetAtom(mobileSidebarAtom);
  const [dialog, setDialog] = useState<"settings" | "invite" | null>(null);
  const { data: space } = useGetSpaceBySlugQuery(spaceSlug);
  const parentId = spaceSlug ? space?.projectId : projectId;
  const { data: projects, error } = useProjects(!!parentId);
  const project = projects?.find((item) => item.id === parentId);
  const membership = project?.spaces.find((item) => item.id === space?.id);
  const scoped = !!(spaceSlug || projectId);
  const canInvite = spaceSlug
    ? !space?.archivedAt && membership?.role === "admin"
    : project?.canManage;
  const canOpenSettings = spaceSlug
    ? !!space && (!parentId || !!space.archivedAt || !!membership)
    : project?.canManage;
  const closeDialog = () => setDialog(null);
  const inviteTrigger = (open: () => void) => (
    <UnstyledButton className={classes.link} w="100%" onClick={open}>
      <IconUserPlus className={classes.linkIcon} /> {t("Invite People")}
    </UnstyledButton>
  );
  const settingsLabel = (
    <>
      <IconSettings className={classes.linkIcon} />
      {t("Settings")}
    </>
  );

  return (
    <footer className={classes.bottomSection} aria-label={t("Sidebar actions")}>
      {error && spaceSlug && parentId && !space?.archivedAt && (
        <Alert color="red">
          {getApiErrorMessage(error, t("Could not load projects"))}
        </Alert>
      )}
      {scoped ? (
        canInvite && inviteTrigger(() => setDialog("invite"))
      ) : (
        <WorkspaceInviteModal renderTrigger={inviteTrigger} />
      )}
      {scoped ? (
        canOpenSettings && (
          <UnstyledButton
            className={classes.link}
            w="100%"
            onClick={() => setDialog("settings")}
          >
            {settingsLabel}
          </UnstyledButton>
        )
      ) : (
        <Link
          className={classes.link}
          to={APP_ROUTE.SETTINGS.ACCOUNT.PROFILE}
          onClick={() => closeMobile(false)}
          data-active={pathname.startsWith("/settings") || undefined}
          aria-current={
            pathname === APP_ROUTE.SETTINGS.ACCOUNT.PROFILE ? "page" : undefined
          }
        >
          {settingsLabel}
        </Link>
      )}
      {dialog === "invite" && canInvite && (
        <Modal
          opened
          centered
          onClose={closeDialog}
          title={t("Invite to {{name}}", {
            name: spaceSlug ? space.name : project.name,
          })}
        >
          <ScopedInviteForm
            projectId={project.id}
            projectName={project.name}
            spaceId={space?.id}
            spaceName={space?.name}
            canInviteToProject={!spaceSlug && project.canManage}
            onClose={closeDialog}
          />
        </Modal>
      )}
      {dialog === "settings" &&
        canOpenSettings &&
        (spaceSlug ? (
          <SpaceSettingsModal
            opened
            onClose={closeDialog}
            spaceId={space.slug}
            initialTab="general"
          />
        ) : (
          <Modal
            opened
            centered
            onClose={closeDialog}
            title={t("Manage access to {{name}}", { name: project.name })}
          >
            <ProjectAccess project={project} />
          </Modal>
        ))}
    </footer>
  );
}
