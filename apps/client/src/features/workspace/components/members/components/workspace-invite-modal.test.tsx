import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { createScopedInvitation } from "@/features/workspace/services/workspace-service";
import type { Project } from "@/features/project/project-query";
import WorkspaceInviteModal from "./workspace-invite-modal";

const auth = vi.hoisted(() => ({ isAdmin: false }));
const projects = vi.hoisted(() => ({ data: [] as Project[] }));
vi.mock("@/hooks/use-user-role", () => ({ default: () => auth }));
vi.mock("@/features/project/project-query", () => ({
  useProjects: () => projects,
  useAccessMembers: () => ({ isSuccess: true, data: [] }),
}));
vi.mock("@/features/workspace/services/workspace-service", () => ({
  createScopedInvitation: vi.fn(),
}));
vi.mock("@/features/group/components/multi-group-select.tsx", () => ({
  MultiGroupSelect: () => null,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values: Record<string, string> = {}) =>
      key.replace(/{{(\w+)}}/g, (_, field) => values[field]),
  }),
}));

beforeAll(() => {
  window.matchMedia ??= (media) => ({
    media,
    matches: false,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  });
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

function show(
  isAdmin: boolean,
  canManage: boolean,
  role: "admin" | "reader",
  sidebar = false,
) {
  auth.isAdmin = isAdmin;
  projects.data = [
    {
      id: "p",
      name: "Design",
      icon: null,
      description: "",
      role: null,
      canManage,
      spaces: [
        {
          id: "s",
          slug: "lab",
          name: "Lab",
          icon: null,
          inheritProjectAccess: false,
          role,
        },
      ],
    },
  ];
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <MantineProvider env="test">
          <WorkspaceInviteModal
            renderTrigger={
              sidebar
                ? (open) => <button onClick={open}>Invite People</button>
                : undefined
            }
          />
        </MantineProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

it("offers only the administered space to a scoped administrator from the sidebar", async () => {
  vi.mocked(createScopedInvitation).mockResolvedValue({ granted: true });
  show(false, false, "admin", true);
  fireEvent.click(screen.getByRole("button", { name: "Invite People" }));
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect((screen.getByLabelText("Invite to") as HTMLSelectElement).value).toBe(
    "space/s",
  );
  expect(screen.queryByRole("option", { name: /workspace-wide/i })).toBeNull();
  expect(
    screen.queryByText("Give access to other open spaces in this project"),
  ).toBeNull();
  fireEvent.change(screen.getByLabelText(/Email/), {
    target: { value: "guest@example.com" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
  await waitFor(() =>
    expect(createScopedInvitation).toHaveBeenCalledWith({
      email: "guest@example.com",
      spaceId: "s",
      projectId: undefined,
      accessRole: "reader",
    }),
  );
});

it("defaults the settings invitation to a scoped destination and opens workspace roles only on explicit selection", () => {
  show(true, true, "admin");
  fireEvent.click(screen.getByRole("button", { name: "Invite members" }));
  const destination = screen.getByLabelText("Invite to");
  expect(screen.getByLabelText("Read only")).toBeTruthy();
  expect(screen.queryByRole("combobox", { name: "Select role" })).toBeNull();
  fireEvent.change(destination, { target: { value: "project/p" } });
  expect(
    screen.getByText("Access includes all open spaces in Design."),
  ).toBeTruthy();
  fireEvent.change(destination, { target: { value: "workspace" } });
  expect(screen.getByRole("combobox", { name: "Select role" })).toBeTruthy();
  expect(screen.queryByLabelText("Read only")).toBeNull();
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
});

it("hides the invitation entry if the user administers neither a project nor a space", () => {
  show(false, false, "reader");
  expect(screen.queryByRole("button", { name: "Invite members" })).toBeNull();
});
