import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactElement } from "react";
import { Link, MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { createStore, Provider } from "jotai";
import { mobileSidebarAtom } from "@/components/layouts/global/hooks/atoms/sidebar-atom";
import GlobalSidebar from "@/components/layouts/global/global-sidebar";
import Home from "@/pages/dashboard/home";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ProjectAccess } from "./project-access";
import { ProjectNavigation } from "./project-navigation";
import type { Project } from "../project-query";

const post = vi.hoisted(() => vi.fn());
vi.mock("@/features/home/components/home-tabs", () => ({
  default: () => <div>Recent activity</div>,
}));
vi.mock("@/features/home/components/home-ai-prompt", () => ({
  default: () => null,
}));
vi.mock("@/lib/api-client", () => ({ default: { post } }));
const getSpaces = vi.hoisted(() => vi.fn());
vi.mock("@/features/space/services/space-service", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/features/space/services/space-service")
  >()),
  getSpaces,
}));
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
  getSpaces.mockResolvedValue({ items: [currentSpace], meta: {} });
});
afterEach(cleanup);

function show(element: ReactElement, initialEntry = "/") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <QueryClientProvider client={client}>
        <MantineProvider env="test">{element}</MantineProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

it("shows a space guest their parent project and granted space without management actions", async () => {
  post.mockResolvedValue({ data: { projects: [project] } });
  show(<ProjectNavigation scope="space" currentSpace={currentSpace} />);
  const trigger = await screen.findByRole("button", { name: "Switch space" });
  expect(trigger.textContent).toContain(space.name);
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.click(trigger);
  const selected = await screen.findByRole("menuitem", { name: space.name });
  expect(selected.getAttribute("href")).toBe("/s/design");
  expect(selected.getAttribute("aria-current")).toBe("page");
  expect(screen.getByText(project.name)).toBeTruthy();
  for (const name of [
    "Create project",
    "Create space",
    "Invite members",
    "Manage project access",
  ]) {
    expect(screen.queryByRole("menuitem", { name })).toBeNull();
  }
  expect(post.mock.calls.map(([url]) => url)).toEqual(["/projects/list"]);
});

it("keeps the project and space switchers on the project overview and off workspace pages", async () => {
  post.mockResolvedValue({ data: { projects: [project, studio] } });
  show(
    <Routes>
      <Route
        element={
          <>
            <ProjectNavigation />
            <ProjectNavigation scope="space" />
            <Link to="/home">Home</Link>
            <Link to="/favorites">Favorites</Link>
            <Link to="/spaces">Spaces</Link>
            <Outlet />
          </>
        }
      >
        <Route path="/projects/:projectId" element={null} />
        <Route path="/favorites" element={null} />
        <Route path="/spaces" element={null} />
        <Route path="/home" element={null} />
      </Route>
    </Routes>,
    "/projects/p",
  );
  const trigger = await screen.findByRole("button", { name: "Switch project" });
  expect(trigger.textContent).toBe("Atlas");
  fireEvent.click(trigger);
  await screen.findByRole("menuitem", { name: "Studio" });
  expect(screen.queryByRole("menuitem", { name: "Design" })).toBeNull();
  fireEvent.click(screen.getByRole("menuitem", { name: "Studio" }));
  await waitFor(() => expect(trigger.textContent).toContain("Studio"));
  fireEvent.click(screen.getByRole("button", { name: "Switch space" }));
  expect(screen.queryByRole("menuitem", { name: "Studio" })).toBeNull();
  expect(
    (await screen.findByRole("menuitem", { name: "Research" })).getAttribute(
      "href",
    ),
  ).toBe("/s/research");
  expect(screen.queryByRole("menuitem", { name: "Design" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Switch space" }));

  for (const name of ["Favorites", "Home", "Favorites", "Spaces"]) {
    fireEvent.click(screen.getByRole("link", { name }));
    expect(screen.queryByRole("button", { name: "Switch project" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Switch space" })).toBeNull();
  }
});

it("lists paginated spaces in the Home sidebar and closes it when a row is opened", async () => {
  const store = createStore();
  store.set(mobileSidebarAtom, true);
  post.mockImplementation(async (route) => ({
    data:
      route === "/projects/list"
        ? { projects: [project] }
        : { items: [], meta: {} },
  }));
  getSpaces.mockImplementation(async ({ cursor }) =>
    cursor
      ? {
          items: [
            { id: "solo", slug: "solo", name: "Personal", projectId: null },
          ],
          meta: {},
        }
      : { items: [currentSpace], meta: { nextCursor: "next" } },
  );
  show(
    <Provider store={store}>
      <HelmetProvider>
        <Routes>
          <Route
            path="/home"
            element={
              <>
                <GlobalSidebar />
                <main>
                  <Home />
                </main>
              </>
            }
          />
          <Route path="/s/solo" element={<h1>Personal space</h1>} />
        </Routes>
      </HelmetProvider>
    </Provider>,
    "/home",
  );
  const sidebar = within(
    screen.getByRole("region", { name: "Spaces you belong to" }),
  );
  expect(
    (await sidebar.findByRole("link", { name: "Design" })).getAttribute("href"),
  ).toBe("/s/design");
  expect(
    within(screen.getByRole("main")).getByText("Recent activity"),
  ).toBeTruthy();
  expect(
    within(screen.getByRole("main")).queryByText("Spaces you belong to"),
  ).toBeNull();
  fireEvent.click(sidebar.getByRole("button", { name: "Load more" }));
  fireEvent.click(await sidebar.findByRole("link", { name: "Personal" }));
  await screen.findByRole("heading", { name: "Personal space" });
  expect(getSpaces).toHaveBeenLastCalledWith(
    expect.objectContaining({ status: "active", cursor: "next" }),
  );
  expect(store.get(mobileSidebarAtom)).toBe(false);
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

it("switches between projects and offers unassigned spaces from the workspace list", async () => {
  post.mockResolvedValue({ data: { projects: [project, studio] } });
  const personal = {
    ...space,
    id: "personal",
    slug: "personal",
    name: "Personal",
    projectId: null,
  };
  getSpaces.mockImplementation(async ({ cursor }) =>
    cursor
      ? { items: [personal], meta: { hasNextPage: false } }
      : {
          items: [currentSpace, research],
          meta: { hasNextPage: true, nextCursor: "page2" },
        },
  );
  show(
    <Routes>
      <Route
        path="/"
        element={
          <ProjectNavigation scope="space" currentSpace={currentSpace} />
        }
      />
      <Route
        path="/s/research"
        element={<ProjectNavigation scope="space" currentSpace={research} />}
      />
    </Routes>,
  );
  const trigger = await screen.findByRole("button", { name: "Switch space" });
  expect(getSpaces).not.toHaveBeenCalled();
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole("menuitem", { name: research.name }));
  await waitFor(() => expect(trigger.textContent).toContain(research.name));
  fireEvent.click(trigger);
  expect(
    (await screen.findByRole("menuitem", { name: space.name })).getAttribute(
      "href",
    ),
  ).toBe("/s/design");
  expect(
    screen
      .getByRole("menuitem", { name: research.name })
      .getAttribute("aria-current"),
  ).toBe("page");
  fireEvent.click(screen.getByRole("menuitem", { name: "Load more" }));
  expect(
    (await screen.findByRole("menuitem", { name: personal.name })).getAttribute(
      "href",
    ),
  ).toBe("/s/personal");
  expect(getSpaces).toHaveBeenLastCalledWith(
    expect.objectContaining({ status: "active", cursor: "page2" }),
  );
});

it("opens settings for the current space and addresses invitations to that space", async () => {
  const settings = vi.fn();
  post.mockImplementation(async (route) =>
    route === "/projects/list"
      ? {
          data: {
            projects: [
              {
                ...project,
                canManage: true,
                spaces: [{ ...space, role: "admin" }],
              },
            ],
          },
        }
      : { data: {} },
  );
  show(
    <ProjectNavigation
      scope="space"
      currentSpace={currentSpace}
      onSpaceSettings={settings}
    />,
  );
  const trigger = await screen.findByRole("button", { name: "Switch space" });
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Settings" }));
  expect(settings).toHaveBeenCalledOnce();
  fireEvent.click(trigger);
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Invite members" }),
  );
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
  show(<ProjectNavigation scope="space" currentSpace={currentSpace} />);
  fireEvent.click(await screen.findByRole("button", { name: "Switch space" }));
  await screen.findByRole("menuitem", { name: space.name });
  expect(screen.queryByRole("menuitem", { name: project.name })).toBeNull();
  expect(screen.queryByRole("menuitem", { name: "Invite members" })).toBeNull();
  expect(screen.queryByRole("menuitem", { name: "Create project" })).toBeNull();
  fireEvent.click(screen.getByRole("menuitem", { name: "Create space" }));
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

it("keeps settings and invitations scoped to the current project on a space route", async () => {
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
  show(<ProjectNavigation currentSpace={currentSpace} />);
  const trigger = await screen.findByRole("button", { name: "Switch project" });
  expect(trigger.textContent).toContain(project.name);
  fireEvent.click(trigger);
  expect(
    (await screen.findByRole("menuitem", { name: project.name })).getAttribute(
      "aria-current",
    ),
  ).toBe("page");
  expect(screen.queryByRole("menuitem", { name: "Create space" })).toBeNull();
  expect(screen.queryByRole("menuitem", { name: space.name })).toBeNull();
  fireEvent.click(screen.getByRole("menuitem", { name: "Settings" }));
  const settings = await screen.findByRole("dialog", {
    name: "Manage access to Atlas",
  });
  fireEvent.keyDown(settings, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(trigger);
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Invite members" }),
  );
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

it("keeps personal spaces outside any project until a project is selected", async () => {
  post.mockResolvedValue({
    data: { projects: [{ ...project, canManage: true }] },
  });
  const store = createStore();
  store.set(mobileSidebarAtom, true);
  show(
    <Provider store={store}>
      <Routes>
        <Route
          path="/"
          element={
            <ProjectNavigation
              currentSpace={{ id: "personal", projectId: null }}
            />
          }
        />
        <Route path="/projects/:projectId" element={<ProjectNavigation />} />
      </Routes>
    </Provider>,
  );
  const trigger = await screen.findByRole("button", { name: "Switch project" });
  expect(trigger.textContent).toBe("Projects");
  fireEvent.click(trigger);
  const option = await screen.findByRole("menuitem", { name: project.name });
  expect(option.hasAttribute("aria-current")).toBe(false);
  expect(screen.queryByRole("menuitem", { name: "Settings" })).toBeNull();
  expect(screen.queryByRole("menuitem", { name: "Invite members" })).toBeNull();
  fireEvent.click(option);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Switch project" }).textContent,
    ).toBe(project.name),
  );
  expect(store.get(mobileSidebarAtom)).toBe(false);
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
      <Route
        path="/s/:spaceSlug"
        element={
          <ProjectNavigation
            currentSpace={{ id: "general", projectId: null }}
          />
        }
      />
      <Route path="/projects/:projectId" element={<ProjectNavigation />} />
    </Routes>,
    "/s/general",
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Switch project" }),
  );
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Create project" }),
  );
  const name = await screen.findByLabelText(/Project name/);
  fireEvent.change(name, { target: { value: "New project" } });
  fireEvent.submit(name.closest("form"));
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Switch project" }).textContent,
    ).toContain("New project"),
  );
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
