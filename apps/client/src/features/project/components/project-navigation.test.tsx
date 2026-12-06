import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { createStore, Provider } from "jotai";
import { currentUserAtom } from "@/features/user/atoms/current-user-atom";
import type { ICurrentUser } from "@/features/user/types/user.types";
import { HeaderNavigation } from "@/components/layouts/global/header-navigation";
import {
  desktopSidebarAtom,
  mobileSidebarAtom,
} from "@/components/layouts/global/hooks/atoms/sidebar-atom";
import GlobalSidebar from "@/components/layouts/global/global-sidebar";
import Home from "@/pages/dashboard/home";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ProjectAccess } from "./project-access";
import { SidebarFooter } from "@/components/layouts/global/sidebar-footer";
import type { Project } from "../project-query";

vi.mock("@/features/space/components/settings-modal", () => ({
  default: ({ spaceId, onClose }: { spaceId: string; onClose: () => void }) => (
    <div role="dialog" aria-label={spaceId}>
      <button onClick={onClose}>Close</button>
    </div>
  ),
}));
const post = vi.hoisted(() => vi.fn());
vi.mock("@/features/home/components/home-tabs", () => ({
  default: () => <div>Recent activity</div>,
}));
vi.mock("@/features/home/components/home-ai-prompt", () => ({
  default: () => null,
}));
vi.mock("@/lib/api-client", () => ({ default: { post } }));
vi.mock("@/main.tsx", async () => ({
  queryClient: new (await import("@tanstack/react-query")).QueryClient(),
}));
const role = vi.hoisted(() => ({ isOwner: false, canCreateProjects: false }));
vi.mock("@/hooks/use-user-role", () => ({ default: () => role }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values: { name?: string; role?: string } = {}) =>
      key
        .replace("{{name}}", values.name ?? "")
        .replace("{{role}}", values.role ?? ""),
  }),
}));

const space = {
  id: "design",
  name: "Design",
  slug: "design",
  icon: null,
  inheritProjectAccess: true,
  role: "reader",
} as const;
const project: Project = {
  id: "p",
  name: "Atlas",
  icon: null,
  description: "",
  canManage: false,
  role: null,
  spaces: [space],
};

const currentSpace = { ...space, projectId: project.id };
const research = {
  ...space,
  id: "research",
  name: "Research",
  slug: "research",
  projectId: "studio",
};
const studio = {
  ...project,
  id: research.projectId,
  name: "Studio",
  spaces: [research],
};

beforeAll(() => {
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: new EventTarget(),
  });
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
  HTMLElement.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  role.isOwner = false;
  role.canCreateProjects = false;
  vi.resetAllMocks();
});
afterEach(cleanup);

function show(
  element: ReactElement,
  initialEntry = "/",
  store = createStore(),
) {
  store.set(currentUserAtom, {
    user: { id: "guest", name: "Sam", email: "sam@example.com" },
    workspace: { id: "workspace", name: "Acme" },
  } as ICurrentUser);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <QueryClientProvider client={client}>
        <MantineProvider env="test">
          <Provider store={store}>{element}</Provider>
        </MantineProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

function Navigation() {
  return (
    <>
      <header>
        <HeaderNavigation />
      </header>
      <nav>
        <GlobalSidebar />
        <SidebarFooter />
      </nav>
    </>
  );
}

it("keeps invitation and creation actions out of a space guest's sidebar", async () => {
  post.mockImplementation(async (route) => ({
    data: route === "/spaces/info" ? currentSpace : { projects: [project] },
  }));
  show(
    <Routes>
      <Route path="/s/:spaceSlug" element={<SidebarFooter />} />
    </Routes>,
    "/s/design",
  );
  await screen.findByRole("button", { name: "Settings" });
  expect(screen.queryByRole("button", { name: "Invite People" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Create space" })).toBeNull();
});

it.each(["/home", "/settings/account/profile", "/ai/chat/draft"])(
  "places workspace invitations before account settings on %s",
  async (path) => {
    post.mockResolvedValue({
      data: { projects: [{ ...project, canManage: true }] },
    });
    show(<SidebarFooter />, path);
    const footer = within(
      screen.getByRole("contentinfo", { name: "Sidebar actions" }),
    );
    const invite = await footer.findByRole("button", { name: "Invite People" });
    const settings = footer.getByRole("link", { name: "Settings" });
    expect(
      invite.compareDocumentPosition(settings) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(settings.getAttribute("href")).toBe("/settings/account/profile");
    fireEvent.click(invite);
    await screen.findByRole("dialog", { name: "Invite people" });
  },
);

it("drills from Home to a project's spaces and returns to the last Home section", async () => {
  const store = createStore();
  store.set(mobileSidebarAtom, true);
  post.mockImplementation(async (route) => ({
    data:
      route === "/projects/list"
        ? { projects: [project, studio] }
        : { items: [], meta: {} },
  }));
  show(
    <Routes>
      <Route path="/home" element={<Navigation />} />
      <Route path="/favorites" element={<Navigation />} />
      <Route path="/projects/:projectId" element={<Navigation />} />
      <Route path="/s/design" element={<h1>Design content</h1>} />
    </Routes>,
    "/home",
    store,
  );
  expect(screen.queryByRole("button", { name: "Sidebar toggle" })).toBeNull();
  const workspace = screen.getByRole("button", { name: /Acme/ });
  fireEvent.click(workspace);
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Hide sidebar" }),
  );
  expect(store.get(mobileSidebarAtom)).toBe(false);
  fireEvent.click(screen.getByRole("link", { name: "Favorites" }));
  act(() => store.set(mobileSidebarAtom, true));
  const projects = within(screen.getByRole("region", { name: "Projects" }));
  fireEvent.click(await projects.findByRole("link", { name: "Atlas" }));
  expect(store.get(mobileSidebarAtom)).toBe(false);
  const header = within(screen.getByRole("banner"));
  await header.findByRole("button", { name: /Atlas/ });
  expect(header.queryByRole("button", { name: "Sidebar toggle" })).toBeNull();
  expect(
    within(screen.getByRole("navigation")).queryByText("Atlas"),
  ).toBeNull();
  const spaces = within(screen.getByRole("region", { name: "Spaces" }));
  expect(
    (await spaces.findByRole("link", { name: "Design" })).getAttribute("href"),
  ).toBe("/s/design");
  expect(spaces.queryByRole("link", { name: "Research" })).toBeNull();
  expect(
    screen.getByRole("link", { name: "Back to Home" }).getAttribute("href"),
  ).toBe("/favorites");
  fireEvent.click(screen.getByRole("link", { name: "Back to Home" }));
  fireEvent.click(await screen.findByRole("link", { name: "Studio" }));
  expect(
    (await screen.findByRole("link", { name: "Research" })).getAttribute(
      "href",
    ),
  ).toBe("/s/research");
  fireEvent.click(screen.getByRole("link", { name: "Back to Home" }));
  fireEvent.click(await screen.findByRole("link", { name: "Atlas" }));
  fireEvent.click(await screen.findByRole("link", { name: "Design" }));
  await screen.findByRole("heading", { name: "Design content" });
});

it.each([false, true])(
  "shows the current space in the account trigger and opens its sidebar (desktop %s)",
  async (desktop) => {
    const matchMedia = window.matchMedia.bind(window);
    const viewport = vi
      .spyOn(window, "matchMedia")
      .mockImplementation((query) => ({
        ...matchMedia(query),
        matches: query.includes("min-width") && desktop,
      }));
    vi.stubEnv("BETA_PUBLIC_SPACES", "true");
    try {
      const store = createStore();
      store.set(desktopSidebarAtom, false);
      post.mockResolvedValue({
        data: { ...currentSpace, archivedAt: "2026-01-01", isPublished: true },
      });
      show(
        <Routes>
          <Route
            path="/s/:spaceSlug/p/:pageSlug"
            element={<HeaderNavigation />}
          />
        </Routes>,
        "/s/design/p/page",
        store,
      );
      const trigger = await screen.findByRole("button", { name: /Design/ });
      expect(within(trigger).getByText("Archived")).toBeTruthy();
      expect(
        within(trigger).getByLabelText("This space is public"),
      ).toBeTruthy();
      expect(
        screen
          .getByRole("link", { name: "Back to project" })
          .getAttribute("href"),
      ).toBe("/projects/p");
      fireEvent.click(trigger);
      await screen.findByRole("menuitem", { name: "My profile" });
      fireEvent.click(screen.getByRole("menuitem", { name: "Show sidebar" }));
      expect(store.get(desktop ? desktopSidebarAtom : mobileSidebarAtom)).toBe(
        true,
      );
      expect(store.get(desktop ? mobileSidebarAtom : desktopSidebarAtom)).toBe(
        false,
      );
    } finally {
      viewport.mockRestore();
      vi.unstubAllEnvs();
    }
  },
);

it("keeps the existing sidebar toggle on settings routes", () => {
  show(<HeaderNavigation />, "/settings/account/profile");
  expect(screen.getByRole("button", { name: "Sidebar toggle" })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Acme/ })).toBeTruthy();
});

it("returns from an unassigned space to Home", async () => {
  post.mockResolvedValue({ data: { ...space, projectId: null } });
  show(
    <Routes>
      <Route path="/s/:spaceSlug" element={<HeaderNavigation />} />
    </Routes>,
    "/s/design",
  );
  await screen.findByRole("button", { name: /Design/ });
  expect(
    screen.getByRole("link", { name: "Back to Home" }).getAttribute("href"),
  ).toBe("/home");
});

it("opens the project overview from an existing Home project link", async () => {
  post.mockResolvedValue({ data: { projects: [project] } });
  show(
    <HelmetProvider>
      <Routes>
        <Route path="/home" element={<Home />} />
        <Route path="/projects/:projectId" element={<Home />} />
      </Routes>
    </HelmetProvider>,
    "/home?project=p",
  );
  await screen.findByRole("heading", { name: project.name });
  expect(
    screen.getByRole("link", { name: space.name }).getAttribute("href"),
  ).toBe("/s/design");
});

it("opens settings for the current space and addresses invitations to that space", async () => {
  post.mockImplementation(async (route) => ({
    data:
      route === "/spaces/info"
        ? currentSpace
        : route === "/projects/list"
          ? {
              projects: [
                {
                  ...project,
                  canManage: true,
                  spaces: [{ ...space, role: "admin" }],
                },
              ],
            }
          : {},
  }));
  show(
    <Routes>
      <Route path="/s/:spaceSlug" element={<SidebarFooter />} />
    </Routes>,
    "/s/design",
  );
  const footer = within(
    screen.getByRole("contentinfo", { name: "Sidebar actions" }),
  );
  const invite = await footer.findByRole("button", { name: "Invite People" });
  expect(
    footer.getAllByRole("button").map((el) => el.textContent.trim()),
  ).toEqual(["Invite People", "Settings"]);
  fireEvent.click(footer.getByRole("button", { name: "Settings" }));
  await screen.findByRole("dialog", { name: "design" });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  fireEvent.click(invite);
  await screen.findByRole("dialog", { name: "Invite to Design" });
  expect(
    screen.queryByLabelText("Give access to other open spaces in this project"),
  ).toBeNull();
  const email = screen.getByRole("textbox", { name: "Email" });
  fireEvent.change(email, { target: { value: "guest@example.com" } });
  fireEvent.submit(email.closest("form"));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith("/workspace/invites/scoped", {
      email: "guest@example.com",
      spaceId: "design",
      projectId: undefined,
      accessRole: "reader",
    }),
  );
});

it("lets appointed project admins create a private space without allowing project creation", async () => {
  post.mockResolvedValue({
    data: { projects: [{ ...project, role: "admin", canManage: true }] },
  });
  show(
    <Routes>
      <Route path="/projects/:projectId" element={<Navigation />} />
    </Routes>,
    "/projects/p",
  );
  const spaces = within(screen.getByRole("region", { name: "Spaces" }));
  const create = await spaces.findByRole("button", { name: "Create space" });
  expect(create.parentElement).toBe(
    spaces.getByRole("heading", { name: "Spaces" }).parentElement,
  );
  expect(create.textContent).toBe("");
  expect(screen.queryByRole("button", { name: "Create project" })).toBeNull();
  expect(spaces.queryByRole("button", { name: "Invite People" })).toBeNull();
  expect(screen.queryByText("Log out")).toBeNull();
  fireEvent.click(create);
  fireEvent.change(await screen.findByLabelText(/Space name/), {
    target: { value: "Secret plans" },
  });
  fireEvent.change(screen.getByLabelText("General access"), {
    target: { value: "restricted" },
  });
  post.mockImplementation(async (route) =>
    route === "/projects/list"
      ? { data: { projects: [project] } }
      : { data: { slug: "secret-plans" } },
  );
  fireEvent.submit(screen.getByLabelText(/Space name/).closest("form"));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/spaces/create",
      expect.objectContaining({
        projectId: project.id,
        name: "Secret plans",
        inheritProjectAccess: false,
      }),
    ),
  );
});

it("keeps visible settings and invitations scoped to the current project", async () => {
  post.mockImplementation(async (route) =>
    route === "/projects/list"
      ? {
          data: {
            projects: [
              { ...project, id: "another", name: "Another", spaces: [] },
              { ...project, canManage: true },
            ],
          },
        }
      : { data: { members: [] } },
  );
  show(
    <Routes>
      <Route path="/projects/:projectId" element={<Navigation />} />
    </Routes>,
    "/projects/p",
  );
  await screen.findByRole("button", { name: /Atlas/ });
  expect(screen.queryByRole("button", { name: "Project options" })).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
  const settings = await screen.findByRole("dialog", {
    name: "Manage access to Atlas",
  });
  fireEvent.keyDown(settings, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Invite People" }));
  await screen.findByRole("dialog", { name: "Invite to Atlas" });
  const email = screen.getByRole("textbox", { name: "Email" });
  fireEvent.change(email, { target: { value: "guest@example.com" } });
  fireEvent.submit(email.closest("form"));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith("/workspace/invites/scoped", {
      email: "guest@example.com",
      projectId: project.id,
      spaceId: undefined,
      accessRole: "reader",
    }),
  );
});

it("lets the deployment owner create and switch to the first project", async () => {
  role.isOwner = true;
  role.canCreateProjects = true;
  const projects: Project[] = [];
  post.mockImplementation(async (route, body) => {
    if (route === "/projects/create") {
      const created = { ...project, ...body, canManage: true, spaces: [] };
      projects.push(created);
      return { data: created };
    }
    return { data: { projects: [...projects] } };
  });
  show(
    <Routes>
      <Route path="/home" element={<Navigation />} />
      <Route path="/projects/:projectId" element={<Navigation />} />
    </Routes>,
    "/home",
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Create project" }),
  );
  const name = await screen.findByLabelText(/Project name/);
  fireEvent.change(name, { target: { value: "New project" } });
  fireEvent.submit(name.closest("form"));
  await screen.findByRole("button", { name: /New project/ });
  expect(post).toHaveBeenCalledWith(
    "/projects/create",
    expect.objectContaining({ name: "New project" }),
  );
});

it("sends a space override and resets it without changing project membership", async () => {
  const adminSpace = { ...space, role: "admin" as const };
  let overrideRole: string | null = null;
  post.mockImplementation(async (route, body: { role?: string }) => {
    if (route === "/projects/set-space-access") overrideRole = body.role;
    return {
      data: {
        members: [
          {
            id: "member",
            name: "Sam",
            email: "sam@example.com",
            role: overrideRole ?? "writer",
            inheritedRole: "writer",
            overrideRole,
          },
        ],
      },
    };
  });
  show(<ProjectAccess project={project} space={adminSpace} />);
  const select = (await screen.findByRole("combobox", {
    name: "Access for Sam",
  })) as HTMLSelectElement;
  fireEvent.change(select, { target: { value: "reader" } });
  await waitFor(() => expect(select.value).toBe("reader"));
  fireEvent.change(select, { target: { value: "" } });
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith("/projects/set-space-access", {
      spaceId: space.id,
      userId: "member",
      role: null,
    }),
  );
  expect(post.mock.calls.some(([url]) => url === "/projects/set-member")).toBe(
    false,
  );
});
