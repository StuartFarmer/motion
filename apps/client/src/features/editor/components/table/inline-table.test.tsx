import { MemoryRouter } from "react-router-dom";
import { PagesByLabelContext } from "../pages-by-label/pages-by-label-context";
import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EditorContent, type Editor, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import {
  CustomTable,
  TableRow,
  TableCell,
  TableHeader,
  type RecordProperty,
} from "@docmost/editor-ext";
import { InlineColumnSettings } from "./inline-column-settings";
import { InlineTableProperties } from "./inline-property-extension";
import { columnCells, commitInlineCell, writeColumn } from "./table-properties";

const post = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ default: { post } }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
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
  post.mockClear();
});
let editor: Editor;
function open(
  content: object | string,
  editable = true,
  settings = false,
  pageId?: string,
) {
  function View() {
    editor = useEditor({
      extensions: [
        StarterKit,
        CustomTable.configure({ resizable: false }),
        TableRow,
        TableCell.extend({ content: "paragraph+" }),
        TableHeader.extend({ content: "paragraph+" }),
        InlineTableProperties,
      ],
      content,
      editable,
    });
    return (
      <>
        <EditorContent editor={editor} />
        {settings && editor && (
          <InlineColumnSettings
            editor={editor}
            table={editor.state.doc.firstChild}
            tablePos={0}
            index={0}
          />
        )}
      </>
    );
  }
  return render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <PagesByLabelContext.Provider value={pageId ? { pageId } : null}>
            <View />
          </PagesByLabelContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  );
}
const property: RecordProperty = {
  id: "75514e3e-f7eb-468c-87fa-41436f63e2da",
  name: "Budget",
  kind: "number",
  options: [],
  revision: 1,
};

it("edits a number in the native editor and reopens its formatted value read-only", async () => {
  const view = open(
    "<table><tr><th>Budget</th><th>Notes</th></tr><tr><td>12</td><td><strong>Original</strong></td></tr></table>",
  );
  const original = editor.state.doc.firstChild;
  act(() => expect(writeColumn(editor, 0, 0, original, property)).toBe(true));
  fireEvent.click(await screen.findByRole("button", { name: /Budget ·/ }));
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "42" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(editor.state.doc.firstChild.lastChild.firstChild.textContent).toBe(
      "42",
    ),
  );
  expect(editor.getHTML()).toContain("<strong>Original</strong>");
  const saved = editor.getJSON();
  view.unmount();
  open(saved, false);
  await waitFor(() =>
    expect(
      document.querySelector(".inline-property-control")?.textContent,
    ).toBe("42"),
  );
  expect(screen.queryByRole("button", { name: /Budget ·/ })).toBeNull();
  expect(post).not.toHaveBeenCalled();
});

it("keeps incompatible values on conversion, inherits a property on adding a row, and keeps old creation dates unknown", () => {
  open("<table><tr><th>Budget</th></tr><tr><td>text</td></tr></table>");
  const before = editor.getJSON();
  expect(writeColumn(editor, 0, 0, editor.state.doc.firstChild, property)).toBe(
    false,
  );
  expect(editor.getJSON()).toEqual(before);
  const formula = { ...property, kind: "formula" } as RecordProperty;
  act(() =>
    expect(
      writeColumn(editor, 0, 0, editor.state.doc.firstChild, formula),
    ).toBe(true),
  );
  expect(editor.state.doc.firstChild.lastChild.attrs.createdAt).toBeNull();
  act(() => {
    editor.commands.setTextSelection(
      columnCells(editor.state.doc.firstChild, 0)[1].offset + 3,
    );
    editor.commands.addRowAfter();
  });
  const row = editor.state.doc.firstChild.lastChild;
  expect(row.firstChild.attrs.columnProperty).toEqual(formula);
  expect(new Date(row.attrs.createdAt).toISOString()).toBe(row.attrs.createdAt);
});

it("renders multiple existing TeX expressions after changing type through the column settings", async () => {
  open(
    String.raw`<table><tr><th>Symbols</th></tr><tr><td>\(A \cup B\), \(A \cap B\)</td></tr></table>`,
    true,
    true,
  );
  fireEvent.change(screen.getByRole("combobox", { name: "Property type" }), {
    target: { value: "formula" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save column" }));
  await waitFor(() =>
    expect(
      document.querySelectorAll(".inline-property-control .katex"),
    ).toHaveLength(2),
  );
  expect(editor.state.doc.firstChild.lastChild.firstChild.textContent).toBe(
    String.raw`\(A \cup B\), \(A \cap B\)`,
  );
  expect(post).not.toHaveBeenCalled();
});

it("preserves the column type when a plain cell is pasted, and lets invalid text be corrected", async () => {
  open("<table><tr><th>Budget</th></tr><tr><td>12</td></tr></table>");
  act(() =>
    expect(
      writeColumn(editor, 0, 0, editor.state.doc.firstChild, property),
    ).toBe(true),
  );
  const cell = editor.state.doc.firstChild.lastChild.firstChild;
  const pos = columnCells(editor.state.doc.firstChild, 0)[1].offset + 1;
  act(() =>
    editor.view.dispatch(
      editor.state.tr
        .replaceWith(
          pos,
          pos + cell.nodeSize,
          cell.type.create(
            null,
            editor.schema.nodes.paragraph.create(
              null,
              editor.schema.text("unknown"),
            ),
          ),
        )
        .setMeta("paste", true),
    ),
  );
  expect(editor.state.doc.nodeAt(pos).attrs.columnProperty).toEqual(property);
  expect(document.querySelector(".inline-property-control")).toBeNull();
  act(() =>
    editor.view.dispatch(editor.state.tr.insertText("99", pos + 2, pos + 9)),
  );
  await waitFor(() =>
    expect(
      document.querySelector(".inline-property-control")?.textContent,
    ).toBe("99"),
  );
});

it("keeps inserted and surviving plain columns independent of a typed neighbour", () => {
  open(
    "<table><tr><th>Budget</th><th>Notes</th></tr><tr><td>12</td><td>plain</td></tr></table>",
  );
  act(() => {
    expect(
      writeColumn(editor, 0, 0, editor.state.doc.firstChild, property),
    ).toBe(true);
    editor.commands.setTextSelection(
      columnCells(editor.state.doc.firstChild, 0)[1].offset + 3,
    );
    editor.commands.addColumnBefore();
  });
  const row = () => editor.state.doc.firstChild.lastChild;
  expect(row().child(0).attrs.columnProperty).toBeNull();
  expect(row().child(1).attrs.columnProperty).toEqual(property);
  expect(row().child(2).attrs.columnProperty).toBeNull();
  act(() => {
    editor.commands.setTextSelection(
      columnCells(editor.state.doc.firstChild, 1)[1].offset + 3,
    );
    editor.commands.deleteColumn();
  });
  expect(row().child(1).attrs.columnProperty).toBeNull();
  expect(row().child(1).textContent).toBe("plain");
});

it("preserves annotations on conversion and when formatted content replaces a typed value", () => {
  open(
    "<table><tr><th>Budget</th></tr><tr><td><strong>12</strong></td></tr></table>",
  );
  expect(writeColumn(editor, 0, 0, editor.state.doc.firstChild, property)).toBe(
    false,
  );
  const pos = columnCells(editor.state.doc.firstChild, 0)[1].offset + 1;
  act(() => {
    editor.view.dispatch(editor.state.tr.removeMark(pos + 2, pos + 4));
    expect(
      writeColumn(editor, 0, 0, editor.state.doc.firstChild, property),
    ).toBe(true);
    editor.view.dispatch(
      editor.state.tr.addMark(
        pos + 2,
        pos + 4,
        editor.schema.marks.bold.create(),
      ),
    );
  });
  expect(document.querySelector(".inline-property-control")).toBeNull();
  expect(() => commitInlineCell(editor, pos, property, 99, 12)).toThrow();
  expect(editor.getHTML()).toContain("<strong>12</strong>");
});

it("resolves outbound links and rollups for the viewer without storing their results on the inline row", async () => {
  const pageId = crypto.randomUUID(),
    targetPageId = crypto.randomUUID(),
    targetBlockId = crypto.randomUUID(),
    record = crypto.randomUUID();
  post.mockImplementation(async (path, body) => {
    expect(path).toBe("/team-databases/inline-model-value");
    expect(body).toMatchObject({
      pageId,
      targetPageId,
      targetBlockId,
      ids: [record],
    });
    return {
      data: {
        value: body.kind === "rollup" ? 9876 : [record],
        linkedRecords: {
          [record]: {
            id: record,
            slugId: "target",
            title: "Private target",
            spaceSlug: "sales",
          },
        },
      },
    };
  });
  const view = open(
    `<table><tr><th>Deal</th><th>Total</th></tr><tr><td>${record}</td><td></td></tr></table>`,
    false,
    false,
    pageId,
  );
  act(() => {
    editor.setEditable(true);
    expect(
      writeColumn(editor, 0, 0, editor.state.doc.firstChild, {
        ...property,
        kind: "relation",
        settings: { targetPageId, targetBlockId },
      }),
    ).toBe(true);
    expect(
      writeColumn(editor, 0, 1, editor.state.doc.firstChild, {
        ...property,
        id: crypto.randomUUID(),
        kind: "rollup",
        settings: {
          relationPropertyId: property.id,
          operation: "sum",
          targetPropertyId: crypto.randomUUID(),
        },
      }),
    ).toBe(true);
  });
  await screen.findByRole("link", { name: "Private target" });
  await screen.findByText("9876");
  const saved = editor.getJSON();
  expect(JSON.stringify(saved)).not.toContain("Private target");
  expect(JSON.stringify(saved)).not.toContain("9876");
  view.unmount();
  post.mockClear();
  open(saved, false);
  await screen.findAllByText("—");
  expect(screen.queryByRole("link")).toBeNull();
  expect(post).not.toHaveBeenCalled();
});
