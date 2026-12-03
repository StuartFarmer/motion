import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import { Collaboration } from "@tiptap/extension-collaboration";
import * as Y from "yjs";
import { StarterKit } from "@tiptap/starter-kit";
import { LinkExtension, Mention, Subpages } from "@docmost/editor-ext";
import { afterEach, expect, it, vi } from "vitest";
import { EditorSpaceContext } from "../components/recently-updated/editor-space-context";
import {
  MoveSelectionShortcut,
  useCreateLinkedPage,
} from "./use-create-linked-page";

const navigate = vi.hoisted(() => vi.fn());
const create = vi.hoisted(() => vi.fn());
const show = vi.hoisted(() => vi.fn());
vi.mock("@/features/page/tree/hooks/use-tree-mutation", () => ({
  useCreateTreePage: (spaceId: string) => {
    expect(spaceId).toBe("space");
    return create;
  },
}));
vi.mock("@mantine/notifications", () => ({ notifications: { show } }));
vi.mock("react-router-dom", () => ({
  useParams: () => ({ spaceSlug: "team" }),
  useNavigate: () => navigate,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

let editor: Editor;
const page = { id: "child", slugId: "abc123", title: null };
function setup(content: string, document?: Y.Doc) {
  editor = new Editor({
    extensions: [
      StarterKit.configure({ link: false, undoRedo: false }),
      MoveSelectionShortcut,
      Subpages,
      LinkExtension,
      Mention,
      ...(document ? [Collaboration.configure({ document })] : []),
    ],
    content,
  });
  if (document) editor.commands.setContent(content);
  renderHook(() => useCreateLinkedPage(editor, "parent", "user"), {
    wrapper: ({ children }) => (
      <EditorSpaceContext.Provider value="space">
        {children}
      </EditorSpaceContext.Provider>
    ),
  });
  return editor.storage.createLinkedPage!;
}
afterEach(() => {
  cleanup();
  editor.destroy();
  vi.resetAllMocks();
});

it("moves formatted words to the child and replaces the mapped range with its mention", async () => {
  const createLinkedPage = setup("<p>Try <strong>Green</strong> tea today</p>");
  editor.commands.setTextSelection({ from: 5, to: 14 });
  create.mockResolvedValue(page);
  const pending = createLinkedPage();
  const repeatedClick = createLinkedPage();
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith("parent", {
    content: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Green", marks: [{ type: "bold" }] },
            { type: "text", text: " tea" },
          ],
        },
      ],
    },
  });
  editor.commands.insertContentAt(1, "Now ");
  editor.commands.setTextSelection(1);
  await Promise.all([pending, repeatedClick]);
  expect(editor.state.selection.from).toBe(1);
  expect(editor.getJSON().content[0].content).toMatchObject([
    { text: "Now Try " },
    {
      type: "mention",
      attrs: { entityId: page.id, slugId: page.slugId, label: "Untitled" },
    },
    { text: " today" },
  ]);
  expect(navigate).toHaveBeenCalledWith("/s/team/p/untitled-abc123", {
    state: { focusPageTitle: "child" },
  });
});

it("uses Enter to move text across blocks and keeps the ordinary Enter at a caret", async () => {
  setup("<h2>First</h2><p>Second</p>");
  create.mockResolvedValue(page);
  editor.commands.setTextSelection({ from: 3, to: 11 });
  editor.commands.keyboardShortcut("Enter");
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  expect(create.mock.calls[0][1].title).toBe("rst");
  expect(create.mock.calls[0][1].content.content).toMatchObject([
    { type: "heading", attrs: { level: 2 }, content: [{ text: "rst" }] },
    { type: "paragraph", content: [{ text: "Sec" }] },
  ]);
  expect(editor.getJSON().content[0].content).toMatchObject([
    { text: "Fi" },
    { type: "mention" },
    { text: "ond" },
  ]);
  const blockCount = editor.state.doc.childCount;
  editor.commands.setTextSelection(2);
  editor.commands.keyboardShortcut("Enter");
  expect(create).toHaveBeenCalledTimes(1);
  expect(editor.state.doc.childCount).toBe(blockCount + 1);
});

it("titles the child from the first line of a selected heading and keeps the full content", async () => {
  const createLinkedPage = setup(
    "<h3>Using <code>&lt;span&gt;</code><br>Guide</h3><p>Details</p>",
  );
  editor.commands.selectAll();
  const content = editor.getJSON();
  create.mockResolvedValue({ ...page, title: "Using <span>" });
  await createLinkedPage();
  expect(create).toHaveBeenCalledWith("parent", {
    title: "Using <span>",
    content,
  });
  expect(editor.getJSON().content[0].content[0]).toMatchObject({
    type: "mention",
    attrs: { label: "Using <span>" },
  });
  expect(navigate).toHaveBeenCalledWith("/s/team/p/using-span-abc123", {
    state: { focusPageTitle: "child" },
  });
});

it.each(["<p>Intro</p>", "<h2></h2>"])(
  "leaves the child untitled when %s precedes a heading",
  async (firstBlock) => {
    const createLinkedPage = setup(firstBlock + "<h2>Later heading</h2>");
    editor.commands.selectAll();
    const content = editor.getJSON();
    create.mockResolvedValue(page);
    await createLinkedPage();
    expect(create).toHaveBeenCalledWith("parent", { content });
  },
);

it("tracks the selected words across a remote collaborative edit", async () => {
  const local = new Y.Doc();
  const remote = new Y.Doc();
  const createLinkedPage = setup("<p>Try Green tea</p>", local);
  Y.applyUpdate(remote, Y.encodeStateAsUpdate(local));
  const other = new Editor({
    extensions: [
      StarterKit.configure({ undoRedo: false }),
      Collaboration.configure({ document: remote }),
    ],
  });
  try {
    editor.commands.setTextSelection({ from: 5, to: 14 });
    create.mockResolvedValue(page);
    const pending = createLinkedPage();
    other.commands.insertContentAt(1, "Now ");
    Y.applyUpdate(local, Y.encodeStateAsUpdate(remote));
    await pending;
    expect(editor.getJSON().content[0].content).toMatchObject([
      { text: "Now Try " },
      { type: "mention", attrs: { entityId: page.id } },
    ]);
  } finally {
    other.destroy();
    editor.destroy();
    remote.destroy();
    local.destroy();
  }
});

it("keeps the selection intact on failure and permits a retry", async () => {
  const createLinkedPage = setup("<p>Green tea</p>");
  editor.commands.setTextSelection({ from: 1, to: 10 });
  create.mockRejectedValueOnce(new Error("Denied")).mockResolvedValueOnce(page);
  await createLinkedPage();
  expect(editor.getHTML()).toBe("<p>Green tea</p>");
  await createLinkedPage();
  expect(editor.getJSON().content[0].content[0].type).toBe("mention");
});

it("leaves replacement text alone when the selected words change during creation", async () => {
  const createLinkedPage = setup("<p>Green tea</p>");
  editor.commands.setTextSelection({ from: 1, to: 10 });
  create.mockResolvedValue(page);
  const pending = createLinkedPage();
  editor.commands.insertContent("Black coffee");
  await pending;
  expect(editor.getHTML()).toBe("<p>Black coffee</p>");
  expect(show).toHaveBeenCalledOnce();
  expect(navigate).not.toHaveBeenCalled();
});

it("replaces only the slash command with an untitled child page mention", async () => {
  const createLinkedPage = setup("<p>Before /page after</p>");
  create.mockResolvedValue({ ...page, title: null });
  await createLinkedPage({ from: 8, to: 13 });
  expect(create).toHaveBeenCalledWith("parent", { content: undefined });
  expect(navigate).not.toHaveBeenCalled();
  expect(editor.getJSON().content[0].content).toMatchObject([
    { text: "Before " },
    {
      type: "mention",
      attrs: {
        entityType: "page",
        entityId: page.id,
        slugId: page.slugId,
        label: "Untitled",
      },
    },
    { text: " after" },
  ]);
});

it("requires editable, nonblank text", async () => {
  const createLinkedPage = setup("<p>A </p>");
  await createLinkedPage();
  editor.commands.setTextSelection({ from: 2, to: 3 });
  await createLinkedPage();
  editor.commands.setTextSelection({ from: 1, to: 2 });
  editor.setEditable(false);
  await createLinkedPage();
  expect(create).not.toHaveBeenCalled();
});

it("keeps a subpages block and its source-owned children intact on Enter", () => {
  setup('<p>Before</p><div data-type="subpages"></div><p>After</p>');
  editor.commands.setTextSelection({
    from: 1,
    to: editor.state.doc.content.size - 1,
  });
  const doc = editor.getJSON();
  editor.commands.keyboardShortcut("Enter");
  expect(editor.getJSON()).toEqual(doc);
  expect(show).toHaveBeenCalledOnce();
  expect(create).not.toHaveBeenCalled();
});

it("nests a whole selected document under its original page", async () => {
  const createLinkedPage = setup("<p>All</p><p>text</p>");
  create.mockResolvedValue(page);
  editor.commands.selectAll();
  const content = editor.getJSON();
  await createLinkedPage();
  expect(create).toHaveBeenCalledWith("parent", { content });
  expect(editor.getJSON().content).toMatchObject([
    {
      type: "paragraph",
      content: [{ type: "mention", attrs: { entityId: page.id } }],
    },
  ]);
});

it("keeps the surrounding code when a selection inside a code block moves", async () => {
  const createLinkedPage = setup("<pre><code>before value after</code></pre>");
  create.mockResolvedValue(page);
  editor.commands.setTextSelection({ from: 8, to: 13 });
  await createLinkedPage();
  expect(create.mock.calls[0][1].content.content).toMatchObject([
    { type: "codeBlock", content: [{ text: "value" }] },
  ]);
  expect(editor.getJSON().content.slice(0, 3)).toMatchObject([
    { type: "codeBlock", content: [{ text: "before " }] },
    { type: "paragraph", content: [{ type: "mention" }] },
    { type: "codeBlock", content: [{ text: " after" }] },
  ]);
});
