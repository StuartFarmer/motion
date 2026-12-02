import { cleanup, renderHook } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import { Collaboration } from "@tiptap/extension-collaboration";
import * as Y from "yjs";
import { StarterKit } from "@tiptap/starter-kit";
import { LinkExtension, Mention } from "@docmost/editor-ext";
import { afterEach, expect, it, vi } from "vitest";
import { EditorSpaceContext } from "../components/recently-updated/editor-space-context";
import { useCreateLinkedPage } from "./use-create-linked-page";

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
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

let editor: Editor;
const page = { id: "child", slugId: "abc123", title: "Green tea" };
function setup(content: string, document?: Y.Doc) {
  editor = new Editor({
    extensions: [
      StarterKit.configure({ link: false, undoRedo: false }),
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

it("links the original formatted words even after an edit elsewhere and a cursor move", async () => {
  const createLinkedPage = setup("<p>Try <strong>Green</strong> tea today</p>");
  editor.commands.setTextSelection({ from: 5, to: 14 });
  create.mockResolvedValue(page);
  const pending = createLinkedPage();
  const repeatedClick = createLinkedPage();
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith("parent", { title: "Green tea" });
  editor.commands.insertContentAt(1, "Now ");
  editor.commands.setTextSelection(1);
  await Promise.all([pending, repeatedClick]);
  expect(editor.state.selection.from).toBe(1);
  expect(editor.getText()).toBe("Now Try Green tea today");
  const links = Array.from(editor.view.dom.querySelectorAll("a"));
  expect(links.map((a) => a.textContent).join("")).toBe("Green tea");
  expect(
    links.every(
      (a) =>
        a.getAttribute("href") === "/s/team/p/green-tea-abc123" &&
        a.dataset.internal === "true",
    ),
  ).toBe(true);
  expect(editor.view.dom.querySelector("strong")?.textContent).toBe("Green");
});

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
    expect(editor.getText()).toBe("Now Try Green tea");
    expect(editor.view.dom.querySelector("a")?.textContent).toBe("Green tea");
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
  expect(editor.view.dom.querySelector("a")?.textContent).toBe("Green tea");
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
});

it("replaces only the slash command with an untitled child page mention", async () => {
  const createLinkedPage = setup("<p>Before /page after</p>");
  create.mockResolvedValue({ ...page, title: null });
  await createLinkedPage({ from: 8, to: 13 });
  expect(create).toHaveBeenCalledWith("parent", { title: undefined });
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

it("requires editable, linkable text for selection-based creation", async () => {
  const createLinkedPage = setup("<p>A <code>code</code></p>");
  await createLinkedPage();
  editor.commands.setTextSelection({ from: 2, to: 3 });
  await createLinkedPage();
  editor.commands.setTextSelection({ from: 3, to: 7 });
  await createLinkedPage();
  editor.commands.setTextSelection({ from: 1, to: 2 });
  editor.setEditable(false);
  await createLinkedPage();
  expect(create).not.toHaveBeenCalled();
});
