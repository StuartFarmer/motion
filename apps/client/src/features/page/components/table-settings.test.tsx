import { MantineProvider } from "@mantine/core";
import { Subpages } from "@docmost/editor-ext";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Editor } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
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
import { pageEditorBindingAtom } from "@/features/editor/atoms/editor-atoms";
import { createFullPageTable } from "../full-page-table";
import { NodeMenu } from "../tree/components/space-tree-node-menu";
import type { IPage } from "../types/page.types";
import { tableDescription, changeTableDescription } from "../table-description";
import { TableSettings } from "./table-settings";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/main.tsx", async () => ({
  queryClient: new (await import("@tanstack/react-query")).QueryClient(),
}));
vi.mock("../queries/page-query", async (original) => ({
  ...(await original<typeof import("../queries/page-query")>()),
  useUpdateTitlePageMutation: () => ({ mutateAsync: save }),
}));

const node = {
  id: "orders",
  name: "Orders",
  slugId: "abc",
  spaceId: "team",
  position: "a0",
  parentPageId: null,
  hasChildren: true,
  isFullPageTable: true,
  children: [],
};
const table = createFullPageTable("Orders", "Open orders");
const page = {
  ...node,
  title: node.name,
  content: table.content,
} as unknown as IPage;
let editor: Editor;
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
  editor = new Editor({
    extensions: [StarterKit, Subpages],
    content: table.content,
  });
  save.mockImplementation(async ({ title }) => ({ ...page, title }));
});
afterEach(() => {
  cleanup();
  editor.destroy();
  vi.unstubAllGlobals();
  save.mockReset();
});

function openMenu({ isTable = true, canEdit = true } = {}) {
  const store = createStore();
  store.set(pageEditorBindingAtom, {
    pageId: page.id,
    editor,
    editable: canEdit,
  });
  function View() {
    const { pathname, search } = useLocation();
    return (
      <>
        <NodeMenu
          node={{ ...node, isFullPageTable: isTable }}
          canEdit={canEdit}
        />
        {pathname === "/s/team/p/orders-abc" &&
          new URLSearchParams(search).has("tableSettings") && (
            <TableSettings page={page} />
          )}
      </>
    );
  }
  render(
    <MantineProvider env="test">
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { enabled: false } } })
        }
      >
        <Provider store={store}>
          <MemoryRouter initialEntries={["/s/team/p/another-page"]}>
            <Routes>
              <Route path="/s/:spaceSlug/p/:pageSlug" element={<View />} />
            </Routes>
          </MemoryRouter>
        </Provider>
      </QueryClientProvider>
    </MantineProvider>,
  );
  fireEvent.click(
    screen.getByRole("button", {
      name: isTable ? /^Table menu for/ : /^Page menu for/,
    }),
  );
}

it("opens another table’s settings from its row and saves both details", async () => {
  openMenu();
  const settings = await screen.findByRole("menuitem", {
    name: "Table settings",
  });
  expect(screen.queryByRole("menuitem", { name: "Export page" })).toBeNull();
  fireEvent.click(settings);
  const name = await screen.findByRole("textbox", { name: /Table name/ });
  const description = screen.getByRole("textbox", { name: "Description" });
  expect((name as HTMLInputElement).value).toBe("Orders");
  expect((description as HTMLTextAreaElement).value).toBe("Open orders");
  fireEvent.change(name, { target: { value: "Invoices" } });
  fireEvent.change(description, {
    target: { value: "Open invoices\nAwaiting payment" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(save).toHaveBeenCalledWith({ pageId: page.id, title: "Invoices" });
  expect(tableDescription(editor.state.doc).text).toBe(
    "Open invoices\nAwaiting payment",
  );
  expect(
    editor.getJSON().content.find((n) => n.type === "subpages").attrs
      .databaseId,
  ).toBe(table.content.content[1].attrs.databaseId);
});

it("preserves a concurrent description edit and the user's draft", async () => {
  openMenu();
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Table settings" }),
  );
  const field = await screen.findByRole("textbox", { name: "Description" });
  fireEvent.change(field, { target: { value: "My draft" } });
  act(() => {
    editor.commands.insertContentAt(1, "Team: ");
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByRole("alert");
  expect((field as HTMLTextAreaElement).value).toBe("My draft");
  expect(tableDescription(editor.state.doc).text).toBe("Team: Open orders");
  expect(save).not.toHaveBeenCalled();
});

it("reports a saved name if a collaborator changes the description during the rename", async () => {
  save.mockImplementationOnce(async ({ title }) => {
    editor.commands.insertContentAt(1, "Team: ");
    return { ...page, title };
  });
  openMenu();
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Table settings" }),
  );
  fireEvent.change(await screen.findByRole("textbox", { name: /Table name/ }), {
    target: { value: "Invoices" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Description" }), {
    target: { value: "My draft" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "The name was saved.",
  );
  expect(tableDescription(editor.state.doc).text).toBe("Team: Open orders");
});

it("keeps page export on documents and hides table settings from readers", async () => {
  openMenu({ isTable: false });
  expect(
    await screen.findByRole("menuitem", { name: "Export page" }),
  ).toBeTruthy();
  expect(screen.queryByRole("menuitem", { name: "Table settings" })).toBeNull();
  cleanup();
  openMenu({ canEdit: false });
  await screen.findByRole("menuitem", { name: "Copy link" });
  expect(screen.queryByRole("menuitem", { name: "Table settings" })).toBeNull();
  expect(screen.queryByRole("menuitem", { name: "Export page" })).toBeNull();
});

it("edits description paragraphs without disturbing surrounding wiki blocks or existing marks", () => {
  const { schema } = editor;
  const heading = schema.nodes.heading.create(
    { level: 2 },
    schema.text("Context"),
  );
  const grid = editor.state.doc.child(1);
  const note = schema.nodes.paragraph.create(
    null,
    schema.text("Below the table"),
  );
  const intro = schema.nodes.paragraph.create(null, [
    schema.text("Open", [schema.marks.bold.create()]),
    schema.text(" orders"),
  ]);
  editor.commands.setContent(
    schema.nodes.doc.create(null, [heading, intro, grid, note]),
  );
  for (const text of [
    "Open\norders",
    "Open orders",
    "",
    "One\n\nThree",
    "One\nThree",
    "",
  ]) {
    const tr = editor.state.tr;
    expect(changeTableDescription(tr, tableDescription(tr.doc), text)).toBe(
      true,
    );
    editor.view.dispatch(tr);
    expect(tableDescription(editor.state.doc).text).toBe(text);
    expect(editor.state.doc.firstChild.eq(heading)).toBe(true);
    expect(editor.state.doc.lastChild.eq(note)).toBe(true);
    expect(
      editor.state.doc.child(editor.state.doc.childCount - 2).eq(grid),
    ).toBe(true);
    if (text.startsWith("Open"))
      expect(editor.state.doc.child(1).firstChild.marks[0].type.name).toBe(
        "bold",
      );
  }
});
