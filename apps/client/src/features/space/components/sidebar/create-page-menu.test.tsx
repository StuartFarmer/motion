import { MantineProvider } from "@mantine/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getFullPageTable } from "@/features/page/full-page-table";
import { useTreeMutation } from "@/features/page/tree/hooks/use-tree-mutation";
import { treeDataAtom } from "@/features/page/tree/atoms/tree-data-atom";
import { CreatePageMenu } from "./create-page-menu";

const create = vi.hoisted(() => vi.fn());
vi.mock("@/lib/config", () => ({
  getSpaceUrl: (slug: string) => "/s/" + slug,
}));
vi.mock("@/features/page/queries/page-query", () => ({
  useCreatePageMutation: () => ({ mutateAsync: create }),
  useUpdatePageMutation: () => ({}),
  useRemovePageMutation: () => ({}),
  useMovePageMutation: () => ({}),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

beforeEach(() => {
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
    parentPageId: null,
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  create.mockReset();
});

function Sidebar() {
  const { handleCreate } = useTreeMutation("team-id");
  const { pathname } = useLocation();
  return (
    <>
      <CreatePageMenu
        spaceId="team-id"
        createPage={(details) => handleCreate(null, details)}
      />
      <output>{pathname}</output>
    </>
  );
}

function renderSidebar() {
  const store = createStore();
  render(
    <MantineProvider env="test">
      <Provider store={store}>
        <MemoryRouter initialEntries={["/s/team"]}>
          <Routes>
            <Route path="/s/:spaceSlug/*" element={<Sidebar />} />
          </Routes>
        </MemoryRouter>
      </Provider>
    </MantineProvider>,
  );
  return store;
}

async function choose(item: "Table" | "Document") {
  fireEvent.click(screen.getByRole("button", { name: "Create new" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

it("creates independent tables, opens their wiki page, and uses the returned name and icon in the tree", async () => {
  const store = renderSidebar();
  await choose("Table");
  const name = screen.getByRole("textbox", { name: /Table name/ });
  await waitFor(() => expect(document.activeElement).toBe(name));
  const submit = screen.getByRole("button", {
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
  });

  await choose("Table");
  fireEvent.change(screen.getByRole("textbox", { name: /Table name/ }), {
    target: { value: "Contacts" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create table" }));
  await screen.findByText("/s/team/p/contacts-slug2");
  const second = create.mock.calls[1][0].content;
  expect(second.content).toHaveLength(1);
  expect(getFullPageTable(second)?.attrs?.databaseId).not.toBe(
    table?.attrs?.databaseId,
  );
});

it("selects an available root name and creates an empty table on implicit submission", async () => {
  const store = renderSidebar();
  await choose("Table");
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
  await choose("Table");
  expect(
    (screen.getByRole("textbox", { name: /Table name/ }) as HTMLInputElement)
      .value,
  ).toBe("Table-2");
});

it("retains a failed draft, cancels cleanly, and keeps document creation available", async () => {
  renderSidebar();
  await choose("Table");
  fireEvent.change(screen.getByRole("textbox", { name: /Table name/ }), {
    target: { value: "Leads" },
  });
  create.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByRole("button", { name: "Create table" }));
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

  await choose("Document");
  await screen.findByText("/s/team/p/untitled-slug2");
  expect(create.mock.calls[1][0]).toEqual({ spaceId: "team-id" });
});
