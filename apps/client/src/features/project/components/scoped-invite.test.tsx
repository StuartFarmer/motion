import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { createScopedInvitation } from "@/features/workspace/services/workspace-service";
import { useAccessMembers } from "../project-query";
import { ScopedInvite } from "./scoped-invite";

vi.mock("@/features/workspace/services/workspace-service", () => ({
  createScopedInvitation: vi.fn(),
}));
vi.mock("../project-query", () => ({
  useAccessMembers: vi.fn(() => ({ isSuccess: true, data: [] })),
}));
vi.mock("@/hooks/use-user-role", () => ({
  default: () => ({ isOwner: false }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: { role: string }) =>
      key.replace("{{role}}", values?.role ?? ""),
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
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function openInvite(spaceId?: string, canInviteToProject = true) {
  vi.mocked(createScopedInvitation).mockResolvedValue({ granted: true });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MantineProvider env="test">
        <ScopedInvite
          projectId="p1"
          projectName="Research"
          spaceId={spaceId}
          spaceName={spaceId && "Lab"}
          canInviteToProject={canInviteToProject}
        />
      </MantineProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Invite" }));
  fireEvent.change(screen.getByLabelText("Email", { exact: false }), {
    target: { value: "ada@example.com" },
  });
}

const otherSpaces = "Give access to other open spaces in this project";

it("defaults a space invitation to a read-only guest", async () => {
  openInvite("s1");
  expect((screen.getByLabelText(otherSpaces) as HTMLInputElement).checked).toBe(
    false,
  );
  expect((screen.getByLabelText("Read only") as HTMLInputElement).checked).toBe(
    true,
  );
  fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
  await waitFor(() =>
    expect(createScopedInvitation).toHaveBeenCalledWith({
      email: "ada@example.com",
      spaceId: "s1",
      projectId: undefined,
      accessRole: "reader",
    }),
  );
});

it("adds other open spaces and editing only when selected", async () => {
  openInvite("s1");
  fireEvent.click(screen.getByLabelText(otherSpaces));
  fireEvent.click(screen.getByLabelText("Read only"));
  fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
  await waitFor(() =>
    expect(createScopedInvitation).toHaveBeenCalledWith({
      email: "ada@example.com",
      spaceId: "s1",
      projectId: "p1",
      accessRole: "writer",
    }),
  );
});

it("keeps a space administrator's invitation local", () => {
  openInvite("s1", false);
  expect(screen.queryByLabelText(otherSpaces)).toBeNull();
  expect(useAccessMembers).toHaveBeenLastCalledWith("p1", undefined, false);
});

it("invites to open spaces from the project page without a direct space grant", async () => {
  openInvite();
  fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
  await waitFor(() =>
    expect(createScopedInvitation).toHaveBeenCalledWith({
      email: "ada@example.com",
      spaceId: undefined,
      projectId: "p1",
      accessRole: "reader",
    }),
  );
});

it("shows an existing project writer and grants only the selected space", async () => {
  vi.mocked(useAccessMembers).mockReturnValue({
    isSuccess: true,
    data: [{ email: "ADA@example.com", role: "writer" }],
  } as ReturnType<typeof useAccessMembers>);
  openInvite("s1");
  expect(screen.getByText("Current project access: Can edit")).toBeTruthy();
  expect(screen.getByText("Existing higher access is preserved.")).toBeTruthy();
  expect(screen.queryByLabelText(otherSpaces)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
  await waitFor(() =>
    expect(createScopedInvitation).toHaveBeenCalledWith({
      email: "ada@example.com",
      spaceId: "s1",
      projectId: undefined,
      accessRole: "reader",
    }),
  );
});
