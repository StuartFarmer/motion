import { useEffect } from "react";
import { useForm } from "@mantine/form";
import {
  Box,
  Button,
  Container,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useMutation } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import useAuth from "@/features/auth/hooks/use-auth";
import classes from "@/features/auth/components/auth.module.css";
import { useGetInvitationQuery } from "@/features/workspace/queries/workspace-query";
import { acceptExistingInvitation } from "@/features/workspace/services/workspace-service";
import useCurrentUser from "@/features/user/hooks/use-current-user";
import { useTranslation } from "react-i18next";
import SsoLogin from "@/ee/components/sso-login";
import APP_ROUTE from "@/lib/app-route";
import { getSpaceUrl } from "@/lib/config";
import { AuthLayout } from "./auth-layout";

export function InviteSignUpForm() {
  const { t } = useTranslation();
  const { invitationId } = useParams();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { data: invitation, isError } = useGetInvitationQuery(
    invitationId,
    token,
  );
  const { data: current, isLoading: checkingUser } = useCurrentUser();
  const { invitationSignup, logoutTo, isLoading } = useAuth();
  const navigate = useNavigate();
  const returnTo = window.location.pathname + window.location.search;
  const loginUrl =
    APP_ROUTE.AUTH.LOGIN + "?" + new URLSearchParams({ redirect: returnTo });
  const destination = invitation?.spaceSlug
    ? getSpaceUrl(invitation.spaceSlug)
    : invitation?.projectId
      ? APP_ROUTE.HOME +
        "?" +
        new URLSearchParams({ project: invitation.projectId })
      : APP_ROUTE.HOME;

  const acceptExisting = useMutation({
    mutationFn: () => acceptExistingInvitation({ invitationId, token }),
    onSuccess: () => window.location.assign(destination),
  });
  const form = useForm({
    initialValues: { name: "", password: "" },
    validate: {
      name: (value) =>
        value.trim().length < 2 ? t("Enter your full name") : null,
      password: (value) =>
        !invitation?.enforceSso && value.length < 8
          ? t("Use at least 8 characters")
          : null,
    },
  });
  useEffect(() => {
    if (invitation && !invitation.accessRole && current?.user)
      navigate(APP_ROUTE.HOME);
  }, [invitation, current, navigate]);

  if (isError || !token)
    return <Text>{t("This invitation link is invalid or has expired.")}</Text>;
  if (!invitation || checkingUser) return null;

  const scoped = !!invitation.accessRole;
  const wrongAccount =
    scoped &&
    current?.user &&
    current.user.email.toLowerCase() !== invitation.email.toLowerCase();

  return (
    <AuthLayout>
      <Container size={420} className={classes.container}>
        <Box p="xl" className={classes.containerBox}>
          <Stack>
            <Title order={2} ta="center" fw={500}>
              {invitation.spaceName ||
                invitation.projectName ||
                t("Join the workspace")}
            </Title>
            {scoped && (
              <Text>
                {invitation.accessRole === "reader"
                  ? t("Read only")
                  : t("Can edit")}
                {invitation.spaceId && " · " + invitation.spaceName}
                {invitation.projectId &&
                  " · " +
                    t("Open spaces in {{project}}", {
                      project: invitation.projectName,
                    })}
              </Text>
            )}
            <TextInput
              label={t("Email")}
              value={invitation.email}
              readOnly
              variant="filled"
            />
            {wrongAccount ? (
              <Button
                onClick={() =>
                  logoutTo(invitation.accountExists ? loginUrl : returnTo)
                }
              >
                {t("Switch account")}
              </Button>
            ) : scoped && current?.user ? (
              <>
                <Button
                  loading={acceptExisting.isPending}
                  onClick={() => acceptExisting.mutate()}
                >
                  {t("Accept invitation")}
                </Button>
                {acceptExisting.isError && (
                  <Text role="alert" c="red">
                    {t("Could not accept this invitation.")}
                  </Text>
                )}
              </>
            ) : invitation.accountExists ? (
              <Button component={Link} to={loginUrl}>
                {t("Sign in to accept")}
              </Button>
            ) : (
              <>
                {!scoped && <SsoLogin />}
                {(scoped || !invitation.enforceSso) && (
                  <form
                    onSubmit={form.onSubmit(({ name, password }) =>
                      invitationSignup(
                        {
                          invitationId,
                          token,
                          name: name.trim(),
                          password: invitation.enforceSso
                            ? undefined
                            : password,
                        },
                        destination,
                      ),
                    )}
                  >
                    <Stack>
                      <TextInput
                        label={t("Name")}
                        required
                        autoComplete="name"
                        variant="filled"
                        {...form.getInputProps("name")}
                      />
                      {!invitation.enforceSso && (
                        <PasswordInput
                          label={t("Password")}
                          required
                          autoComplete="new-password"
                          variant="filled"
                          visibilityToggleButtonProps={{
                            "aria-label": t("Toggle password visibility"),
                          }}
                          {...form.getInputProps("password")}
                        />
                      )}
                      <Button type="submit" fullWidth loading={isLoading}>
                        {t("Sign Up")}
                      </Button>
                    </Stack>
                  </form>
                )}
              </>
            )}
          </Stack>
        </Box>
      </Container>
    </AuthLayout>
  );
}
