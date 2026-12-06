import { Suspense } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { BrowserRouter, Route, Routes, useParams } from "react-router-dom";
import { MantineProvider } from "@mantine/core";
import { createStore, Provider } from "jotai";
import { treeDataAtom } from "../atoms/tree-data-atom";
import { openTreeNodesAtom } from "../atoms/open-tree-nodes-atom";
import type { SpaceTreeNode } from "../types";
import { afterEach, expect, it, vi } from "vitest";
import SpaceTree from "./space-tree";

const pages = {
  pages: [
    {
      items: ["First", "Second", "Third"].map((title, i) => ({
        id: title,
        slugId: String(i),
        title,
        position: String(i),
        spaceId: "team",
        isFullPageTable: i === 0,
        icon: i === 0 ? "📚" : "▦",
      })),
    },
  ],
};

const { breadcrumbs, childrenOf } = vi.hoisted(() => ({
  breadcrumbs: vi.fn(),
  childrenOf: vi.fn(),
}));
vi.mock("@/features/page/services/page-service", () => ({
  getPageBreadcrumbs: breadcrumbs,
}));
const current = vi.hoisted(() => ({ page: undefined as object | undefined }));
vi.mock("@/main.tsx", () => ({ queryClient: {} }));
vi.mock("@/features/page/queries/page-query", () => ({
  useGetRootSidebarPagesQuery: () => ({ data: pages }),
  usePageQuery: () => ({ data: current.page }),
  useUpdatePageMutation: () => ({}),
  fetchAllAncestorChildren: childrenOf,
}));
vi.mock("../hooks/use-tree-mutation", () => ({ useTreeMutation: () => ({}) }));
vi.mock("./space-tree-node-menu", () => ({ NodeMenu: () => null }));
vi.mock("@/components/ui/emoji-picker", () => ({ default: () => null }));
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 32,
        size: 32,
      })),
    getTotalSize: () => count * 32,
    scrollToIndex: () => {},
  }),
}));

afterEach(() => {
  current.page = undefined;
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

function renderTree(store = createStore(), path = "/s/team/p/first-0") {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  window.history.replaceState(null, "", path);
  let resume: () => void;
  let blocked = true;
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  function Page() {
    const { pageSlug } = useParams();
    if (pageSlug === "second-1" && blocked) throw gate;
    return <h1>{pageSlug}</h1>;
  }
  render(
    <MantineProvider env="test">
      <Provider store={store}>
        <BrowserRouter>
          <Suspense fallback={null}>
            <Routes>
              <Route
                path="/s/:spaceSlug/p/:pageSlug"
                element={
                  <>
                    <SpaceTree spaceId="team" readOnly />
                    <Page />
                  </>
                }
              />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </Provider>
    </MantineProvider>,
  );
  return () =>
    act(async () => {
      blocked = false;
      resume();
    });
}

const row = (name: string) => screen.getByRole("treeitem", { name });

it("lists full-page tables and documents once under their own headings, regardless of icon", () => {
  renderTree();
  const pages = within(screen.getByRole("tree", { name: "Pages" }));
  const tables = within(screen.getByRole("tree", { name: "Tables" }));
  expect(
    pages.getAllByRole("treeitem").map((el) => el.getAttribute("aria-label")),
  ).toEqual(["Second", "Third"]);
  expect(
    tables.getAllByRole("treeitem").map((el) => el.getAttribute("aria-label")),
  ).toEqual(["First"]);
});

it("opens a named table view inside its page from the space tree", async () => {
  const viewId = "ab337a3d-7802-4c33-80cc-1607e50a7c43";
  current.page = {
    ...pages.pages[0].items[0],
    content: { type: "doc", content: [{ type: "subpages", attrs: {
      databaseId: "funding", layout: "table", fullPage: true,
      savedViews: [{ id: viewId, name: "Funding pipeline", layout: "board" }],
    } }] },
  };
  renderTree();
  const tables = within(screen.getByRole("tree", { name: "Tables" }));
  const link = await tables.findByRole("treeitem", { name: "Funding pipeline" });
  expect(link.getAttribute("aria-level")).toBe("2");
  fireEvent.click(link);
  expect(window.location.pathname).toBe("/s/team/p/first-0");
  expect(new URLSearchParams(window.location.search).get("view.funding")).toBe(viewId);
  expect(row("Funding pipeline").getAttribute("aria-selected")).toBe("true");
});
it("reveals a directly linked table view below a collapsed table", async () => {
  current.page = {
    ...pages.pages[0].items[0],
    content: {
      type: "doc",
      content: [
        {
          type: "subpages",
          attrs: {
            databaseId: "funding",
            layout: "table",
            fullPage: true,
          },
        },
      ],
    },
  };
  const store = createStore();
  store.set(openTreeNodesAtom, { First: false });
  renderTree(store, "/s/team/p/first-0?view.funding=board");
  expect(
    (await screen.findByRole("treeitem", { name: "Board" })).getAttribute(
      "aria-selected",
    ),
  ).toBe("true");
});

function mousePointer(link: HTMLElement, type: "pointerdown" | "pointerup") {
  // jsdom does not provide a PointerEvent constructor.
  fireEvent(
    link,
    Object.assign(new MouseEvent(type, { bubbles: true, button: 0 }), {
      pointerType: "mouse",
    }),
  );
}
async function clickRow(name: string) {
  const link = row(name);
  mousePointer(link, "pointerdown");
  expect(link.getAttribute("aria-selected")).toBe("true");
  mousePointer(link, "pointerup");
  fireEvent.click(link);
  await act(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
  });
}

it("keeps the clicked row selected from mouse-down until the new route commits", async () => {
  const finish = renderTree();
  await clickRow("Second");
  expect(window.location.pathname).toBe("/s/team/p/second-1");
  expect(screen.getByRole("heading").textContent).toBe("first-0");
  expect(row("Second").getAttribute("aria-selected")).toBe("true");
  expect(row("First").hasAttribute("aria-selected")).toBe(false);
  await finish();
  expect(screen.getByRole("heading").textContent).toBe("second-1");
  expect(row("Second").getAttribute("aria-selected")).toBe("true");
});

it("gives the latest click the selection when it supersedes a pending page", async () => {
  const finish = renderTree();
  await clickRow("Second");
  await clickRow("Third");
  await finish();
  expect(screen.getByRole("heading").textContent).toBe("third-2");
  expect(row("Third").getAttribute("aria-current")).toBe("page");
});

it("restores the current selection when the mouse is released outside the tree", () => {
  renderTree();
  mousePointer(row("Second"), "pointerdown");
  expect(row("Second").getAttribute("aria-selected")).toBe("true");
  mousePointer(screen.getByRole("heading"), "pointerup");
  expect(row("First").getAttribute("aria-selected")).toBe("true");
  expect(window.location.pathname).toBe("/s/team/p/first-0");
});

it("follows Back when the clicked route has not committed yet", async () => {
  const finish = renderTree();
  await clickRow("Second");
  await act(async () => {
    const back = new Promise<Event>((resolve) =>
      window.addEventListener("popstate", resolve, { once: true }),
    );
    window.history.back();
    await back;
  });
  expect(window.location.pathname).toBe("/s/team/p/first-0");
  expect(row("First").getAttribute("aria-selected")).toBe("true");
  await finish();
});

it("reveals a cached linked page and preserves unrelated expanded branches", () => {
  const store = createStore();
  const child = {
    id: "child",
    slugId: "0",
    name: "Linked page",
    spaceId: "team",
  };
  store.set(treeDataAtom, [
    {
      id: "Second",
      name: "Second",
      spaceId: "team",
      hasChildren: true,
      children: [child],
    },
  ] as SpaceTreeNode[]);
  store.set(openTreeNodesAtom, { Second: false, other: true });
  current.page = child;
  renderTree(store);

  expect(row("Linked page").getAttribute("aria-selected")).toBe("true");
  expect(store.get(openTreeNodesAtom)).toEqual({ Second: true, other: true });
});

it("loads missing descendants below a cached ancestor when following a deep link", async () => {
  const store = createStore();
  const leaf = {
    id: "leaf",
    name: "Deep link",
    slugId: "0",
    spaceId: "team",
    children: [],
  };
  const branch = {
    id: "branch",
    name: "Branch",
    spaceId: "team",
    hasChildren: true,
    children: [],
  };
  const root = {
    id: "Second",
    name: "Second",
    spaceId: "team",
    hasChildren: true,
    children: [branch],
  };
  store.set(treeDataAtom, [root] as SpaceTreeNode[]);
  breadcrumbs.mockResolvedValue([root, branch, leaf]);
  childrenOf.mockImplementation(async ({ pageId }) =>
    pageId === root.id ? [branch] : [leaf],
  );
  current.page = leaf;
  renderTree(store);

  const linked = await screen.findByRole("treeitem", { name: "Deep link" });
  expect(linked.getAttribute("aria-level")).toBe("3");
  expect(linked.getAttribute("aria-selected")).toBe("true");
  expect(store.get(openTreeNodesAtom)).toEqual({ Second: true, branch: true });
});

it.each([true, false])(
  "restores nested branches when the returning root is expanded: %s",
  async (open) => {
    const store = createStore();
    const root = {
      id: "Second",
      name: "Second",
      spaceId: "team",
      hasChildren: true,
      children: [],
    };
    const leaf = {
      id: "nested",
      name: "Restored child",
      slugId: "child",
      spaceId: "team",
      children: [],
    };
    const branch = { ...root, id: "branch", name: "Remembered folder" };
    store.set(treeDataAtom, [root] as SpaceTreeNode[]);
    store.set(openTreeNodesAtom, { Second: open, branch: true, Third: false });
    childrenOf.mockImplementation(async ({ pageId }) =>
      pageId === root.id ? [branch] : [leaf],
    );
    renderTree(store);
    if (!open) {
      const folder = row("Second");
      folder.focus();
      fireEvent.keyDown(folder, { key: "ArrowRight" });
    }
    await screen.findByRole("treeitem", { name: "Restored child" });
    expect(store.get(openTreeNodesAtom)).toEqual({
      Second: true,
      branch: true,
      Third: false,
    });
  },
);
