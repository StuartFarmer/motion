import { act, render, waitFor } from "@testing-library/react";
import { type Editor } from "@tiptap/core";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { TitleEditor } from "./title-editor";

const { save } = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/features/page/queries/page-query", () => ({
  useUpdateTitlePageMutation: () => ({ mutateAsync: save }),
  updatePageData: vi.fn(),
}));
vi.mock("@/features/websocket/use-query-emit.ts", () => ({
  useQueryEmit: () => vi.fn(),
}));
vi.mock("@/ee/page-verification/hooks/use-page-edit-mode", () => ({
  usePageEditMode: () => ({ editMode: "edit", isCheckingLock: false }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (text: string) => text }),
}));
vi.mock("@/features/editor/extensions/emoji-command.ts", async () => {
  const { Extension } = await import("@tiptap/core");
  return { default: Extension.create({ name: "emojiCommand" }) };
});

function page(title: string) {
  return (
    <MemoryRouter>
      <TitleEditor
        pageId="page-a"
        slugId="slug"
        spaceSlug="space"
        title={title}
        editable
      />
    </MemoryRouter>
  );
}

beforeEach(() => {
  save.mockClear();
  save.mockImplementation(async ({ title }) => ({ id: "page-a", title }));
});

it("saves the final title on navigation even when it matches the initial title", async () => {
  const { container, rerender, unmount } = render(page("Original"));
  const element = container.querySelector(
    '[aria-label="Page title"]',
  ) as HTMLElement & { editor: Editor };
  act(() => {
    element.editor.commands.setContent("Renamed", { emitUpdate: true });
  });
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith({ pageId: "page-a", title: "Renamed" }),
  );
  rerender(page("Renamed"));
  act(() => {
    element.editor.commands.setContent("Original", { emitUpdate: true });
  });
  unmount();
  expect(save.mock.calls.map(([value]) => value.title)).toEqual([
    "Renamed",
    "Original",
  ]);
});

it("opens and refreshes a plain text title literally, including an empty title", () => {
  const { getByLabelText, rerender, unmount } = render(page("Using <span>"));
  const title = getByLabelText("Page title") as HTMLElement & {
    editor: Editor;
  };
  expect(title.textContent).toBe("Using <span>");
  rerender(page(""));
  expect(title.editor.isEmpty).toBe(true);
  rerender(page("Using <div> &amp;"));
  expect(title.textContent).toBe("Using <div> &amp;");
  act(() => {
    title.editor.commands.insertContentAt(
      title.editor.state.doc.content.size - 1,
      " tags",
    );
  });
  unmount();
  expect(save).toHaveBeenLastCalledWith({
    pageId: "page-a",
    title: "Using <div> &amp; tags",
  });
});

it("focuses the extracted page title as soon as editing is available", async () => {
  const tree = (editable: boolean) => (
    <MemoryRouter
      initialEntries={[
        { pathname: "/s/team/p/slug", state: { focusPageTitle: "child" } },
      ]}
    >
      <TitleEditor
        pageId="child"
        slugId="slug"
        spaceSlug="team"
        title=""
        editable={editable}
      />
    </MemoryRouter>
  );
  const { getByLabelText, rerender } = render(tree(false));
  const previouslyFocused = document.body.appendChild(
    document.createElement("button"),
  );
  previouslyFocused.focus();
  const title = getByLabelText("Page title");
  rerender(tree(true));
  await waitFor(() => expect(document.activeElement).toBe(title));
  previouslyFocused.remove();
});
