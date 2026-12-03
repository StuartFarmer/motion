import { useState, type ReactNode } from "react";
import { Button, Modal, NativeSelect, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import useUserRole from "@/hooks/use-user-role";
import { ScopedInviteForm } from "@/features/project/components/scoped-invite";
import { useProjects } from "@/features/project/project-query";
import { WorkspaceInviteForm } from "./workspace-invite-form";

interface Props {
  renderTrigger?: (open: () => void) => ReactNode;
}

export default function WorkspaceInviteModal({ renderTrigger }: Props) {
  const { t } = useTranslation();
  const { isAdmin } = useUserRole();
  const { data: projects } = useProjects();
  const [params] = useSearchParams();
  const [opened, { open, close }] = useDisclosure(false);
  const [destination, setDestination] = useState("");
  const destinations = (projects ?? []).flatMap((project) => {
    const spaces = project.spaces
      .filter((space) => space.role === "admin")
      .map((space) => ({
        value: "space/" + space.id,
        label: t("{{project}} / {{space}}", {
          project: project.name,
          space: space.name,
        }),
        project,
        space,
      }));
    return project.canManage
      ? [
          ...spaces,
          {
            value: "project/" + project.id,
            label: t("All open spaces in {{project}}", {
              project: project.name,
            }),
            project,
            space: undefined,
          },
        ]
      : spaces;
  });
  const preferred =
    destinations.find((item) => item.project.id === params.get("project")) ??
    destinations[0];
  const selected = destination
    ? destinations.find((item) => item.value === destination)
    : preferred;
  const workspaceWide = isAdmin && destination === "workspace";
  if (!isAdmin && !destinations.length) return null;

  function openInvite() {
    setDestination(preferred?.value ?? "");
    open();
  }

  return (
    <>
      {renderTrigger ? (
        renderTrigger(openInvite)
      ) : (
        <Button onClick={openInvite}>{t("Invite members")}</Button>
      )}
      <Modal
        opened={opened}
        onClose={close}
        title={t("Invite people")}
        centered
      >
        <Stack>
          <NativeSelect
            label={t("Invite to")}
            value={selected?.value ?? (workspaceWide ? "workspace" : "")}
            onChange={(event) => setDestination(event.currentTarget.value)}
          >
            <option value="" disabled>
              {t("Choose a destination")}
            </option>
            {destinations.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
            {isAdmin && (
              <option value="workspace">
                {t("Workspace-wide invitation (roles and groups)")}
              </option>
            )}
          </NativeSelect>
          {selected && (
            <ScopedInviteForm
              key={selected.value}
              projectId={selected.project.id}
              projectName={selected.project.name}
              canInviteToProject={selected.project.canManage}
              spaceId={selected.space?.id}
              spaceName={selected.space?.name}
              onClose={close}
            />
          )}
          {workspaceWide && (
            <>
              <Text size="sm" c="dimmed">
                {t(
                  "This invitation grants workspace membership and access through the groups you select.",
                )}
              </Text>
              <WorkspaceInviteForm onClose={close} />
            </>
          )}
        </Stack>
      </Modal>
    </>
  );
}
