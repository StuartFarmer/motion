import { useState } from "react";
import {
  Button,
  Checkbox,
  CopyButton,
  Group,
  Modal,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { createScopedInvitation } from "@/features/workspace/services/workspace-service";
import { useAccessMembers } from "../project-query";
import { getApiErrorMessage } from "@/lib/api-error";
import useUserRole from "@/hooks/use-user-role";

interface Props {
  projectId: string;
  projectName: string;
  spaceId?: string;
  spaceName?: string;
  canInviteToProject?: boolean;
}

export function ScopedInvite(props: Props) {
  const { t } = useTranslation();
  const [opened, { open, close }] = useDisclosure(false);
  return (
    <>
      <Button onClick={open}>{t("Invite")}</Button>
      <Modal
        opened={opened}
        onClose={close}
        title={t("Invite to {{name}}", {
          name: props.spaceName ?? props.projectName,
        })}
        centered
      >
        {opened && <ScopedInviteForm {...props} onClose={close} />}
      </Modal>
    </>
  );
}

export function ScopedInviteForm({
  projectId,
  projectName,
  spaceId,
  canInviteToProject,
  onClose,
}: Props & { onClose: () => void }) {
  const { t } = useTranslation();
  const { isOwner } = useUserRole();
  const canInviteProject = canInviteToProject ?? isOwner;
  const [email, setEmail] = useState("");
  const [includeProject, setIncludeProject] = useState(false);
  const [readOnly, setReadOnly] = useState(true);
  const members = useAccessMembers(projectId, undefined, canInviteProject);
  const knownRole =
    canInviteProject &&
    members.data?.find(
      (member) => member.email.toLowerCase() === email.trim().toLowerCase(),
    )?.role;
  const canAddProject = canInviteProject && members.isSuccess && !knownRole;
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () =>
      createScopedInvitation({
        email: email.trim(),
        projectId:
          !spaceId || (canAddProject && includeProject) ? projectId : undefined,
        spaceId,
        accessRole: readOnly ? "reader" : "writer",
      }),
    onSuccess: (result) => {
      if (result.granted) {
        for (const key of [
          "projects",
          "project-access",
          "spaces",
          "spaceMembers",
        ]) {
          void queryClient.invalidateQueries({ queryKey: [key] });
        }
      } else {
        void queryClient.invalidateQueries({ queryKey: ["invitations"] });
      }
      if (!result.inviteLink) {
        notifications.show({
          message: t(result.granted ? "Access granted" : "Invitation sent"),
        });
        onClose();
      }
    },
  });

  if (mutation.data?.inviteLink) {
    return (
      <Stack>
        <Text>
          {t(
            mutation.data.emailFailed
              ? "Email delivery is unavailable. Share the invitation link."
              : "Share this invitation link with {{email}}.",
            { email },
          )}
        </Text>
        <TextInput
          readOnly
          label={t("Invitation link")}
          value={mutation.data.inviteLink}
          onFocus={(event) => event.currentTarget.select()}
        />
        <CopyButton value={mutation.data.inviteLink}>
          {({ copy, copied }) => (
            <Button onClick={copy}>{t(copied ? "Copied" : "Copy link")}</Button>
          )}
        </CopyButton>
      </Stack>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate();
      }}
    >
      <Stack>
        <TextInput
          type="email"
          label={t("Email")}
          required
          autoFocus
          value={email}
          onChange={(event) => {
            setEmail(event.currentTarget.value);
            setIncludeProject(false);
          }}
        />
        {knownRole && (
          <Text size="sm">
            {t("Current project access: {{role}}", {
              role: t(
                knownRole === "admin"
                  ? "Admin"
                  : knownRole === "writer"
                    ? "Can edit"
                    : "Can view",
              ),
            })}
          </Text>
        )}
        {spaceId && canAddProject && (
          <Checkbox
            label={t("Give access to other open spaces in this project")}
            checked={includeProject}
            onChange={(event) => setIncludeProject(event.currentTarget.checked)}
          />
        )}
        {!spaceId && (
          <Text size="sm">
            {t("Access includes all open spaces in {{project}}.", {
              project: projectName,
            })}
          </Text>
        )}
        <Checkbox
          label={t("Read only")}
          description={t("Existing higher access is preserved.")}
          checked={readOnly}
          onChange={(event) => setReadOnly(event.currentTarget.checked)}
        />
        {mutation.isError && (
          <Text c="red" role="alert">
            {getApiErrorMessage(
              mutation.error,
              t("Could not send invitation."),
            )}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {t("Send invitation")}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
