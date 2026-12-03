import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import api from "@/lib/api-client";
import { getApiErrorMessage } from "@/lib/api-error";

export type ProjectRole = "reader" | "writer" | "admin";
export type SpaceOverride = "reader" | "writer" | "none";

export interface ProjectSpace {
  id: string;
  name: string;
  slug: string;
  icon: string | null;
  logo?: string | null;
  inheritProjectAccess: boolean;
  role: ProjectRole;
}

export interface Project {
  id: string;
  name: string;
  icon: string | null;
  description: string | null;
  canManage: boolean;
  role: ProjectRole | null;
  spaces: ProjectSpace[];
}

interface AccessMember {
  id: string;
  name: string;
  email: string;
  role: ProjectRole | null;
  inheritedRole?: "reader" | "writer" | null;
  overrideRole?: SpaceOverride | null;
}

export function useProjects(enabled = true) {
  return useQuery({
    queryKey: ["projects"],
    enabled,
    queryFn: async () =>
      (await api.post<{ projects: Project[] }>("/projects/list")).data.projects,
    refetchOnMount: true,
  });
}

export function useAccessMembers(
  projectId: string,
  spaceId?: string,
  enabled = true,
) {
  return useQuery({
    queryKey: ["project-access", projectId, spaceId],
    enabled,
    queryFn: async () => {
      const response = await api.post<{ members: AccessMember[] }>(
        spaceId ? "/projects/space-access" : "/projects/members",
        spaceId ? { spaceId } : { projectId },
      );
      return response.data.members;
    },
    refetchOnMount: true,
  });
}

export function useProjectMutation<T, R>(mutationFn: (data: T) => Promise<R>) {
  const client = useQueryClient();
  const { t } = useTranslation();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      client.invalidateQueries({
        predicate: ({ queryKey }) =>
          [
            "projects",
            "project-access",
            "spaces",
            "space",
            "spaceMembers",
          ].includes(String(queryKey[0])),
      }),
    onError: (error) =>
      notifications.show({
        color: "red",
        message: getApiErrorMessage(error, t("Something went wrong")),
      }),
  });
}
