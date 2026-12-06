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
import { createStore, Provider } from "jotai";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getFullPageTable } from "@/features/page/full-page-table";
import { treeDataAtom } from "@/features/page/tree/atoms/tree-data-atom";
import { SpaceSidebar } from "./space-sidebar";

const create = vi.hoisted(() => vi.fn());
const space = vi.hoisted(() => ({
  id: "team-id",
  name: "Team",
  projectId: null as string | null,
  slug: "team",
  archivedAt: null as string | null,
  membership: { permissions: [{ action: "manage", subject: "page" }] },
}));
const emptyRoots = { pages: [{ items: [] }] };
vi.mock("@/main.tsx", () => ({ queryClient: {} }));
vi.mock("@/features/space/services/space-watcher-service", () => ({
  getSpaceWatchStatus: async () => ({ watching: false }),
}));
vi.mock("@/features/space/queries/space-query", () => ({
  useGetSpaceBySlugQuery: () => ({ data: space }),
}));
vi.mock("./switch-space", () => ({ SwitchSpace: () => null }));
vi.mock("@/components/common/export-modal", () => ({ default: () => null }));
vi.mock("@/features/page/components/page-import-modal", () => ({
  default: () => null,
}));
vi.mock("@/features/space/components/settings-modal", () => ({
  default: () => null,
}));
vi.mock("@/features/project/components/project-navigation", () => ({
  ProjectNavigation: () => null,
}));
vi.mock("@/features/page/tree/components/space-tree-node-menu", () => ({
  NodeMenu: () => null,
}));
vi.mock("@/components/ui/emoji-picker", () => ({ default: () => null }));
vi.mock("@/lib/config", () => ({
  getAvatarUrl: () => undefined,
  getSpaceUrl: (slug: string) => "/s/" + slug,
  getProjectUrl: (id: string) => "/projects/" + id,
  isBetaPublicSpaces: () => false,
  isCloud: () => false,
}));
vi.mock("@/features/page/queries/page-query", () => ({
  useGetRootSidebarPagesQuery: () => ({ data: emptyRoots }),
  usePageQuery: () => ({}),
  useCreatePageMutation: () => ({ mutateAsync: create }),
  useUpdatePageMutation: () => ({}),
  useRemovePageMutation: () => ({}),
  useMovePageMutation: () => ({}),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

beforeEach(() => {
  space.membership.permissions = [{ action: "manage", subject: "page" }];
  space.archivedAt = null;
  space.projectId = null;
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  create.mockImplementation(async (page) => ({
    ...page,
    id: "page-" + create.mock.calls.length,
    slugId: "slug" + create.mock.calls.length,
    position: "a0",
    isFullPageTable: !!getFullPageTable(page.content),
    parentPageId: null,
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  create.mockReset();
});

function Sidebar() {
  const { pathname } = useLocation();
  return (
    <>
      <SpaceSidebar />
      <output>{pathname}</output>
    </>
  );
}

function renderSidebar() {
  const store = createStore();
  render(
    <MantineProvider env="test">
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { enabled: false } } })
        }
      >
        <Provider store={store}>
          <MemoryRouter initialEntries={["/s/team"]}>
            <Routes>
              <Route path="/s/:spaceSlug/*" element={<Sidebar />} />
            </Routes>
          </MemoryRouter>
        </Provider>
      </QueryClientProvider>
    </MantineProvider>,
  );
  return store;
}

function openTable() {
  const tables = within(screen.getByRole("region", { name: "Tables" }));
  fireEvent.click(tables.getByRole("button", { name: "Create table" }));
  expect(screen.getByRole("dialog", { name: "Create table" })).toBeTruthy();
}

it("limits the Pages menu to page actions", async () => {
  renderSidebar();
  const pages = within(screen.getByRole("region", { name: "Pages" }));
  fireEvent.click(pages.getByRole("button", { name: "Pages menu" }));
  const items = within(await screen.findByRole("menu")).getAllByRole(
    "menuitem",
  );
  expect(items.map((item) => item.textContent)).toEqual([
    "Templates",
    "Import pages",
    "Trash",
  ]);
});

it("creates independent tables, opens their wiki page, and uses the returned name and icon in the tree", async () => {
  const store = renderSidebar();
  openTable();
  const name = screen.getByRole("textbox", { name: /Table name/ });
  await waitFor(() => expect(document.activeElement).toBe(name));
  const submit = within(screen.getByRole("dialog")).getByRole("button", {
    name: "Create table",
  }) as HTMLButtonElement;
  fireEvent.change(name, { target: { value: "  " } });
  expect(submit.disabled).toBe(true);
  fireEvent.change(name, { target: { value: "  Orders  " } });
  fireEvent.click(screen.getByRole("button", { name: "Add description" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Description" }), {
    target: { value: "Orders <in progress>" },
  });
  fireEvent.click(submit);
  await screen.findByText("/s/team/p/orders-slug1");
  const payload = create.mock.calls[0][0];
  const table = getFullPageTable(payload.content);
  expect(payload).toMatchObject({ title: "Orders", spaceId: "team-id" });
  expect(payload.parentPageId).toBeUndefined();
  expect(payload.content.content).toEqual([
    {
      type: "paragraph",
      content: [{ type: "text", text: "Orders <in progress>" }],
    },
    {
      type: "subpages",
      attrs: {
        layout: "table",
        fullPage: true,
        databaseId: expect.any(String),
      },
    },
  ]);
  expect(store.get(treeDataAtom)[0]).toMatchObject({
    name: "Orders",
    icon: payload.icon,
    isFullPageTable: true,
  });

  openTable();
  fireEvent.change(screen.getByRole("textbox", { name: /Table name/ }), {
    target: { value: "Contacts" },
  });
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Create table",
    }),
  );
  await screen.findByText("/s/team/p/contacts-slug2");
  const second = create.mock.calls[1][0].content;
  expect(second.content).toHaveLength(1);
  expect(getFullPageTable(second)?.attrs?.databaseId).not.toBe(
    table?.attrs?.databaseId,
  );
});

it("selects an available root name and creates an empty table on implicit submission", async () => {
  const store = renderSidebar();
  openTable();
  const name = screen.getByRole("textbox", {
    name: /Table name/,
  }) as HTMLInputElement;
  await waitFor(() => expect(document.activeElement).toBe(name));
  expect(name.value).toBe("Table-1");
  expect([name.selectionStart, name.selectionEnd]).toEqual([
    0,
    name.value.length,
  ]);
  // jsdom does not dispatch the browser's implicit form submission on Enter.
  if (fireEvent.keyDown(name, { key: "Enter" }))
    act(() => name.form!.requestSubmit());
  await screen.findByText("/s/team/p/table-1-slug1");
  const page = create.mock.calls[0][0];
  expect(page.title).toBe("Table-1");
  expect(page.content.content).toHaveLength(1);
  expect(getFullPageTable(page.content)?.attrs.layout).toBe("table");

  const first = store.get(treeDataAtom)[0];
  act(() =>
    store.set(treeDataAtom, [
      first,
      { ...first, spaceId: "another-space", id: "another", name: "Table-2" },
    ]),
  );
  openTable();
  expect(
    (screen.getByRole("textbox", { name: /Table name/ }) as HTMLInputElement)
      .value,
  ).toBe("Table-2");
});

it("retains a failed draft, cancels cleanly, and keeps document creation available", async () => {
  renderSidebar();
  openTable();
  fireEvent.change(screen.getByRole("textbox", { name: /Table name/ }), {
    target: { value: "Leads" },
  });
  create.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Create table",
    }),
  );
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  expect(
    (screen.getByRole("textbox", { name: /Table name/ }) as HTMLInputElement)
      .value,
  ).toBe("Leads");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(create).toHaveBeenCalledTimes(1);

  fireEvent.click(
    within(screen.getByRole("region", { name: "Pages" })).getByRole("button", {
      name: "Create page",
    }),
  );
  await screen.findByText("/s/team/p/untitled-slug2");
  expect(create.mock.calls[1][0]).toEqual({ spaceId: "team-id" });
});

it.each(["reader", "archived"])(
  "keeps both sections visible without creation controls for a %s space",
  (mode) => {
    if (mode === "reader")
      space.membership.permissions = [{ action: "read", subject: "page" }];
    else space.archivedAt = "2026-12-01";
    renderSidebar();
    for (const label of ["Pages", "Tables"])
      expect(screen.getByRole("region", { name: label })).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /^Create (page|table|new)$/ }),
    ).toBeNull();
  },
);

it("links a space to its parent project and an unassigned space to Home", () => {
  space.projectId = "atlas";
  renderSidebar();
  expect(screen.getByRole("heading", { name: "Team" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Space options" })).toBeNull();
  expect(
    screen.getByRole("link", { name: "Back to project" }).getAttribute("href"),
  ).toBe("/projects/atlas");
  cleanup();
  space.projectId = null;
  renderSidebar();
  expect(
    screen.getByRole("link", { name: "Back to Home" }).getAttribute("href"),
  ).toBe("/home");
});
