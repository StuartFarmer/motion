import {
  Alert,
  Box,
  Divider,
  Group,
  Loader,
  NativeSelect,
  Stack,
  Text,
} from "@mantine/core";
import { useTranslation } from "react-i18next";
import useUserRole from "@/hooks/use-user-role";
import api from "@/lib/api-client";
import { getApiErrorMessage } from "@/lib/api-error";
import {
  Project,
  ProjectRole,
  ProjectSpace,
  SpaceOverride,
  useAccessMembers,
  useProjectMutation,
} from "../project-query";
import { ScopedInvite } from "./scoped-invite";

export function ProjectAccess({
  project,
  space,
}: {
  project: Project;
  space?: ProjectSpace;
}) {
  const { t } = useTranslation();
  const { isOwner } = useUserRole();
  const members = useAccessMembers(project.id, space?.id);
  const setSpaceAccess = useProjectMutation((inheritProjectAccess: boolean) =>
    api.post("/projects/update-space", {
      spaceId: space.id,
      inheritProjectAccess,
    }),
  );
  const setMember = useProjectMutation(
    async ({
      userId,
      role,
    }: {
      userId: string;
      role: ProjectRole | SpaceOverride | null;
    }) => {
      if (space)
        await api.post("/projects/set-space-access", {
          spaceId: space.id,
          userId,
          role,
        });
      else
        await api.post("/projects/set-member", {
          projectId: project.id,
          userId,
          role,
        });
    },
  );

  const labels = {
    reader: t("Can view"),
    writer: t("Can edit"),
    admin: t("Admin"),
    none: t("No access"),
  };
  return (
    <Stack gap="md">
      {space && (
        <NativeSelect
          label={t("General access")}
          description={
            space.inheritProjectAccess
              ? t("Project members inherit their project role in this space.")
              : t("Only people with a space grant can access this space.")
          }
          data={[
            { value: "project", label: t("Open to project") },
            { value: "restricted", label: t("Restricted") },
          ]}
          disabled={setSpaceAccess.isPending}
          value={space.inheritProjectAccess ? "project" : "restricted"}
          onChange={(e) =>
            setSpaceAccess.mutate(e.currentTarget.value === "project")
          }
        />
      )}
      <ScopedInvite
        projectId={project.id}
        projectName={project.name}
        spaceId={space?.id}
        spaceName={space?.name}
        canInviteToProject={project.canManage}
      />
      <Divider />
      <Text fw={600} size="sm">
        {t("Members")}
      </Text>
      {space && (
        <Text size="xs" c="dimmed">
          {t(
            "A space override changes access for this space. Reset it to restore access from project, direct, or group membership.",
          )}
        </Text>
      )}
      {members.isPending && <Loader size="sm" />}
      {members.isError && (
        <Alert color="red">
          {getApiErrorMessage(members.error, t("Could not load members"))}
        </Alert>
      )}
      {members.data?.length === 0 && (
        <Text size="sm" c="dimmed">
          {t("No members yet")}
        </Text>
      )}
      {members.data?.map((member) => {
        const effectiveRole = labels[member.role ?? "none"];
        return (
          <Group key={member.id} wrap="nowrap" gap="xs" justify="space-between">
            <Box style={{ minWidth: 0 }}>
              <Text size="sm" fw={500} truncate>
                {member.name}
              </Text>
              <Text size="xs" c="dimmed" truncate>
                {member.email}
              </Text>
              {space && (
                <Text size="xs" c="dimmed">
                  {member.inheritedRole === member.role &&
                  member.inheritedRole &&
                  !member.overrideRole
                    ? t("{{role}} from project", { role: effectiveRole })
                    : effectiveRole}
                </Text>
              )}
            </Box>
            {member.role === "admin" && (space || !isOwner) ? (
              <Text size="sm">{labels.admin}</Text>
            ) : (
              <NativeSelect
                size="xs"
                aria-label={t("Access for {{name}}", { name: member.name })}
                disabled={setMember.isPending}
                value={
                  space ? (member.overrideRole ?? "") : (member.role ?? "")
                }
                onChange={(e) =>
                  setMember.mutate({
                    userId: member.id,
                    role: (e.currentTarget.value || null) as
                      | ProjectRole
                      | SpaceOverride
                      | null,
                  })
                }
              >
                {space && <option value="">{t("Use default access")}</option>}
                <option value="reader">{labels.reader}</option>
                <option value="writer">{labels.writer}</option>
                {!space && isOwner && (
                  <option value="admin">{labels.admin}</option>
                )}
                <option value={space ? "none" : ""}>
                  {space ? labels.none : t("Remove member")}
                </option>
              </NativeSelect>
            )}
          </Group>
        );
      })}
    </Stack>
  );
}
