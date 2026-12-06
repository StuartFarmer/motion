import {
  Alert,
  Container,
  Group,
  Loader,
  NavLink,
  Space,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import HomeTabs from "@/features/home/components/home-tabs";
import HomeAiPrompt from "@/features/home/components/home-ai-prompt";
import { useTranslation } from "react-i18next";
import { DocumentTitle } from "@/components/ui/document-title.tsx";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { useSpaceDestination } from "@/features/space/last-space-page";
import { SpaceAvatar } from "@/features/space/components/space-avatar";
import { useProjects } from "@/features/project/project-query";
import CreateSpaceModal from "@/features/space/components/create-space-modal";
import { getProjectUrl } from "@/lib/config";

export default function Home() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const { projectId } = useParams();
  if (projectId) return <ProjectHome projectId={projectId} />;
  const legacyProjectId = params.get("project");
  if (legacyProjectId)
    return <Navigate to={getProjectUrl(legacyProjectId)} replace />;

  return (
    <>
      <DocumentTitle title={t("Home")} />
      <Container size={"900"} pt="xl">
        <HomeAiPrompt />

        <Space h="xl" />

        <HomeTabs />
      </Container>
    </>
  );
}

function ProjectHome({ projectId }: { projectId: string }) {
  const spaceDestination = useSpaceDestination();
  const { t } = useTranslation();
  const projects = useProjects();
  const project = projects.data?.find((item) => item.id === projectId);

  return (
    <Container size="900" pt="xl">
      <DocumentTitle title={project?.name ?? t("Project")} />
      {projects.isPending ? (
        <Loader size="sm" />
      ) : project ? (
        <Stack>
          <Group justify="space-between">
            <Title order={1} size="h2">
              {project.icon} {project.name}
            </Title>
            {project.canManage && <CreateSpaceModal projectId={project.id} />}
          </Group>
          {project.description && <Text c="dimmed">{project.description}</Text>}
          <Title order={2} size="h5">
            {t("Spaces")}
          </Title>
          {project.spaces.length === 0 && (
            <Text size="sm" c="dimmed">
              {t("No spaces yet")}
            </Text>
          )}
          {project.spaces.map((space) => (
            <NavLink
              key={space.id}
              component={Link}
              to={spaceDestination(space)}
              label={space.name}
              leftSection={<SpaceAvatar {...space} />}
            />
          ))}
        </Stack>
      ) : (
        <Alert color="red">
          {projects.isError
            ? t("Could not load projects")
            : t("Project unavailable")}
        </Alert>
      )}
    </Container>
  );
}
