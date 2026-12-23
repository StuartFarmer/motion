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
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { IPage } from "@/features/page/types/page.types";
import type {
  NamedDatabaseView,
  DatabaseViewSettings,
} from "@docmost/editor-ext";
import { PageDatabase } from "./page-database-block";
import TableViewEmbed from "./table-view-embed";
import { tableEmbedLink } from "@/features/page/table-view-links";
import { PagesByLabelContext } from "../pages-by-label/pages-by-label-context";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  properties: vi.fn(),
  settings: vi.fn(),
  post: vi.fn(),
  source: vi.fn(),
}));
vi.mock("@/lib/api-client", () => ({ default: { post: api.post } }));
vi.mock("./database-properties", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./database-properties")>()),
  getDatabaseProperties: (pageId, blockId) =>
    api.properties(pageId, blockId) ??
    Promise.resolve({ properties: [], cells: [] }),
}));
vi.mock("@/features/page/services/page-service", () => ({
  getAllSidebarPages: api.list,
  updatePage: api.update,
}));
vi.mock("@/features/page/queries/page-query", () => ({
  usePageQuery: api.source,
  useUpdatePageMutation: () => ({ mutateAsync: api.update, reset: vi.fn() }),
  useCreatePageMutation: () => ({ mutateAsync: api.create, isPending: false }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, string>) =>
      key.replace(/{{(\w+)}}/g, (_, name) => vars?.[name] ?? ""),
  }),
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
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

function openDatabase(
  editable = true,
  blockId = "parent",
  savedGroup?: string,
  fullPage = false,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  function View() {
    const [groupBy, setGroupBy] = useState(savedGroup);
    const [layout, setLayout] = useState<"table" | "board">("table");
    const [savedViews, setSavedViews] = useState<NamedDatabaseView[]>([]);
    const [viewSettings, setViewSettings] = useState<DatabaseViewSettings>({});
    return (
      <PageDatabase
        pageId="parent"
        spaceId="space"
        defaultLayout={layout}
        editable={editable}
        fullPage={fullPage}
        blockId={blockId}
        groupBy={groupBy}
        viewSettings={viewSettings}
        savedViews={savedViews}
        onSettingsChange={(changes) => {
          api.settings(changes);
          if (changes.groupBy !== undefined) setGroupBy(changes.groupBy);
          if (changes.layout) setLayout(changes.layout);
          if (changes.savedViews) setSavedViews(changes.savedViews);
          if (changes.viewSettings) setViewSettings(changes.viewSettings);
        }}
      />
    );
  }
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/s/work/p/table-one"]}>
        <MantineProvider env="test">
          <View />
        </MantineProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("opens a full-page grid with a view selector, search and filtered record count", async () => {
  api.list.mockResolvedValue({
    pages: [
      {
        items: [
          { id: "1", slugId: "one", title: "Active" },
          { id: "2", slugId: "two", title: "Closed" },
        ],
      },
    ],
  });
  const blockId = "019a2b3c-0000-7000-8000-000000000001";
  openDatabase(true, blockId, undefined, true);
  expect(await screen.findByText("2 records")).toBeTruthy();
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "active" },
  });
  expect(screen.getByText("1 record")).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: "Database view" }), {
    target: { value: "board" },
  });
  expect(await screen.findByRole("region", { name: "All pages" })).toBeTruthy();
  const execCommand = document.execCommand;
  const copied = vi.fn();
  document.execCommand = (command) => {
    copied(command, document.querySelector("textarea")?.value);
    return true;
  };
  try {
    fireEvent.click(screen.getByRole("button", { name: "Copy view to embed" }));
    await waitFor(() =>
      expect(copied).toHaveBeenCalledWith(
        "copy",
        tableEmbedLink("/s/work/p/table-one", blockId, "board"),
      ),
    );
  } finally {
    document.execCommand = execCommand;
  }
});

it("embeds the selected source view and withholds records when access or the view is lost", async () => {
  const blockId = "019a2b3c-0000-7000-8000-000000000001";
  const viewId = "019a2b3c-0000-7000-8000-000000000002";
  const saved = {
    id: viewId,
    name: "Open tickets",
    layout: "table",
    viewSettings: {
      table: {
        filter: { field: "title", operator: "contains", value: "Active" },
      },
    },
  };
  const source = {
    id: "source",
    spaceId: "space",
    title: "Tickets",
    slugId: "one",
    space: { slug: "work" },
    content: {
      type: "doc",
      content: [
        {
          type: "subpages",
          attrs: {
            fullPage: false,
            databaseId: blockId,
            layout: "table",
            savedViews: [saved],
          },
        },
      ],
    },
  };
  source.content.content.unshift({
    type: "subpages",
    attrs: { ...source.content.content[0].attrs, databaseId: viewId, savedViews: [] },
  });
  api.source.mockReturnValue({ data: source });
  api.list.mockResolvedValue({
    pages: [
      {
        items: [
          { id: "1", slugId: "first", title: "Active ticket" },
          { id: "2", slugId: "second", title: "Closed ticket" },
        ],
      },
    ],
  });
  const client = new QueryClient();
  const embed = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MantineProvider env="test">
          <PagesByLabelContext.Provider
            value={{ pageId: "host", spaceId: "other-space" }}
          >
            <TableViewEmbed
              src={tableEmbedLink("/s/work/p/tickets-one", blockId, viewId)}
            />
          </PagesByLabelContext.Provider>
        </MantineProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  api.source.mockReturnValue({
    data: source,
    isFetching: true,
    isFetchedAfterMount: false,
  });
  const ui = render(embed());
  expect(screen.queryByRole("table")).toBeNull();
  api.source.mockReturnValue({ data: source });
  ui.rerender(embed());
  expect(
    (await screen.findByRole("link", { name: "Active ticket" })).getAttribute(
      "href",
    ),
  ).toBe("/s/work/p/active-ticket-first");
  expect(api.list).toHaveBeenCalledWith({ pageId: "source", blockId });
  expect(screen.queryByText("Closed ticket")).toBeNull();
  expect(screen.queryByRole("button", { name: "New" })).toBeNull();
  expect(screen.queryByRole("combobox", { name: "Database view" })).toBeNull();
  api.source.mockReturnValue({ data: source, isError: true });
  ui.rerender(embed());
  expect(screen.getByText("This table view is unavailable.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
  source.content.content[1].attrs.savedViews = [];
  api.source.mockReturnValue({ data: source });
  ui.rerender(embed());
  expect(screen.getByText("This table view is unavailable.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});

it("creates one page, moves its card, and reads the selected group value in a fresh table", async () => {
  const records: Partial<IPage>[] = [];
  api.list.mockImplementation(async () => ({
    pages: [{ items: structuredClone(records) }],
  }));
  api.create.mockImplementation(async (input) => {
    records.push({ ...input, id: "record", slugId: "task", canEdit: true });
  });
  const region = {
    id: "region",
    name: "Region",
    kind: "select",
    options: ["Swiss", "International"],
    revision: 1,
  };
  let value: string | null = null;
  api.properties.mockImplementation(async () => ({
    properties: [region],
    cells:
      value === null
        ? []
        : [{ recordId: "record", propertyId: region.id, value }],
  }));
  api.post.mockImplementation(async (_path, input) => {
    value = input.value;
  });

  const table = openDatabase();
  fireEvent.click(await screen.findByRole("button", { name: "New" }));
  fireEvent.change(await screen.findByLabelText("Record title"), {
    target: { value: "Draft" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  const url = (await screen.findByRole("link", { name: "Draft" })).getAttribute(
    "href",
  );
  expect(api.create).toHaveBeenCalledWith({
    spaceId: "space",
    parentPageId: "parent",
    title: "Draft",
  });
  fireEvent.click(screen.getByRole("button", { name: "Board" }));
  expect(screen.getByRole("region", { name: "All pages" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "View settings" }));
  const groupBy = await screen.findByLabelText("Group by");
  fireEvent.change(groupBy, { target: { value: "region" } });
  expect(api.settings).toHaveBeenCalledWith({ groupBy: "region" });
  fireEvent.keyDown(groupBy, { key: "Escape" });
  const card = within(screen.getByRole("region", { name: "No value" }))
    .getByRole("link")
    .closest("[draggable=true]");
  const transfer = new Map<string, string>();
  const dataTransfer = {
    setData: (key: string, value: string) => transfer.set(key, value),
    getData: (key: string) => transfer.get(key),
    get types() {
      return [...transfer.keys()];
    },
  };
  fireEvent.dragStart(card, { dataTransfer });
  const target = screen.getByRole("region", { name: "International" });
  fireEvent.dragOver(target, { dataTransfer });
  expect(target.getAttribute("data-over")).toBe("true");
  expect(within(target).getByText("Draft").getAttribute("aria-hidden")).toBe(
    "true",
  );
  fireEvent.dragEnd(card);
  expect(target.hasAttribute("data-over")).toBe(false);
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.dragStart(card, { dataTransfer });
  fireEvent.dragOver(target, { dataTransfer });
  fireEvent.drop(target, {
    dataTransfer,
  });
  await waitFor(() =>
    expect(
      within(screen.getByRole("region", { name: "International" }))
        .getByRole("link")
        .getAttribute("href"),
    ).toBe(url),
  );
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith("/team-databases/set-cell", {
      pageId: "parent",
      blockId: "parent",
      recordId: "record",
      id: "region",
      revision: 1,
      value: "International",
      previous: null,
    }),
  );
  table.unmount();
  openDatabase(false);
  const row = (await screen.findByRole("link", { name: "Draft" })).closest(
    "tr",
  );
  expect(within(row).getByText("International")).toBeTruthy();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
});

it("edits a typed column and shows its persisted value on a board card", async () => {
  const property = {
    id: "estimate",
    name: "Estimate",
    kind: "number",
    options: [],
    revision: 1,
  };
  let value: number | null = null;
  api.list.mockResolvedValue({
    pages: [
      { items: [{ id: "r", title: "Draft", slugId: "draft", canEdit: true }] },
    ],
  });
  api.properties.mockImplementation(async () => ({
    properties: [property],
    cells:
      value === null ? [] : [{ recordId: "r", propertyId: "estimate", value }],
  }));
  api.post.mockImplementation(async (_url, payload) => {
    value = payload.value;
  });
  const editor = openDatabase();
  fireEvent.click(
    await screen.findByRole("button", { name: "Estimate · Draft" }),
  );
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith("/team-databases/set-cell", {
      pageId: "parent",
      blockId: "parent",
      recordId: "r",
      id: "estimate",
      revision: 1,
      value: 0,
      previous: null,
    }),
  );
  editor.unmount();
  openDatabase(false);
  await screen.findByText("Estimate");
  fireEvent.click(screen.getByRole("button", { name: "Board" }));
  const field = await screen.findByText("Estimate", { selector: "dt" });
  expect(field.nextElementSibling?.textContent).toBe("0");
  expect(screen.queryByRole("button", { name: "Add column" })).toBeNull();
});

it("shows the same saved cover in the grid and on a board card, keeping the page link when the image fails", async () => {
  const coverPhoto = "/api/files/496d8fbc-623f-4835-95e3-054b26765959/team.jpg";
  api.list.mockResolvedValue({
    pages: [
      {
        items: [
          { id: "a", title: "Team", slugId: "team", coverPhoto },
          { id: "b", title: "Notes", slugId: "notes", coverPhoto: null },
        ],
      },
    ],
  });
  openDatabase(false);
  const rowLink = await screen.findByRole("link", { name: "Team" });
  expect(rowLink.querySelector("img")?.getAttribute("src")).toContain(
    "team.jpg",
  );
  fireEvent.click(await screen.findByRole("button", { name: "Board" }));
  const lane = await screen.findByRole("region", { name: "All pages" });
  const photos = lane.querySelectorAll("img");
  expect(photos).toHaveLength(1);
  expect(photos[0].src).toContain(
    "/files/496d8fbc-623f-4835-95e3-054b26765959/team.jpg",
  );
  fireEvent.error(photos[0]);
  expect(lane.querySelector("img:not([hidden])")).toBeNull();
  expect(within(lane).getByRole("link", { name: "Team" })).toBeTruthy();
});

it("adds a select column with its choices to an existing database", async () => {
  const properties = [];
  api.list.mockResolvedValue({ pages: [{ items: [] }] });
  api.properties.mockImplementation(async () => ({
    properties: [...properties],
    cells: [],
  }));
  api.post.mockImplementation(async (_url, input) => {
    properties.push({ ...input, id: "priority", revision: 1 });
  });
  openDatabase();
  fireEvent.click(await screen.findByRole("button", { name: "Add column" }));
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.change(screen.getByLabelText("Column name"), {
    target: { value: "Priority" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Select" }));
  for (const option of ["High", "Low"]) {
    fireEvent.change(dialog.getByLabelText("New option"), {
      target: { value: option },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Add option" }));
  }
  fireEvent.click(dialog.getByRole("button", { name: "Save column" }));
  expect(
    await screen.findByRole("columnheader", { name: "Priority" }),
  ).toBeTruthy();
  expect(api.post).toHaveBeenCalledWith(
    "/team-databases/save-property",
    expect.objectContaining({
      pageId: "parent",
      name: "Priority",
      kind: "select",
      options: ["High", "Low"],
    }),
  );
});

it("changes a column type from its header while retaining the column identity", async () => {
  const column = {
    id: "budget",
    revision: 3,
    name: "Budget",
    kind: "text",
    options: [],
  };
  api.list.mockResolvedValue({ pages: [] });
  api.properties.mockResolvedValue({ properties: [column], cells: [] });
  api.post
    .mockResolvedValueOnce({ data: { kinds: ["text", "number"] } })
    .mockResolvedValue({});
  openDatabase();
  fireEvent.click(await screen.findByRole("button", { name: "Budget" }));
  const panel = within(
    await screen.findByRole("dialog", { name: "Edit column" }),
  );
  expect(panel.queryByRole("button", { name: "Number" })).toBeNull();
  fireEvent.click(panel.getByRole("button", { name: /Change type/ }));
  const number = panel.getByRole<HTMLButtonElement>("button", {
    name: "Number",
  });
  await waitFor(() => expect(number.disabled).toBe(false));
  expect(api.post).toHaveBeenCalledWith("/team-databases/type-options", {
    pageId: "parent",
    blockId: "parent",
    id: column.id,
    revision: column.revision,
  });
  const date = panel.getByRole<HTMLButtonElement>("button", { name: "Date" });
  expect(date.disabled).toBe(true);
  fireEvent.click(date);
  expect(panel.queryByRole("button", { name: "Save column" })).toBeNull();
  fireEvent.click(number);
  fireEvent.click(panel.getByRole("button", { name: "Save column" }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith("/team-databases/save-property", {
      ...column,
      blockId: "parent",
      pageId: "parent",
      kind: "number",
    }),
  );
});

it("creates a Number column directly from the inline name and type picker", async () => {
  api.list.mockResolvedValue({ pages: [] });
  api.post.mockResolvedValue({});
  openDatabase();
  fireEvent.click(await screen.findByRole("button", { name: "Add column" }));
  const input = within(screen.getByRole("table")).getByRole("textbox", {
    name: "Column name",
  });
  const dialog = within(
    await screen.findByRole("dialog", { name: "Add column" }),
  );
  fireEvent.change(input, { target: { value: "Budget" } });
  fireEvent.click(dialog.getByRole("button", { name: "Number" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(api.post).toHaveBeenCalledWith(
    "/team-databases/save-property",
    expect.objectContaining({
      pageId: "parent",
      name: "Budget",
      kind: "number",
      options: [],
    }),
  );
});

it("starts independent blocks empty and associates new records with their own block", async () => {
  const rows: Partial<IPage>[] = [];
  api.list.mockImplementation(async ({ blockId }) => ({
    pages: [{ items: rows.filter((r) => r.teamDatabaseId === blockId) }],
  }));
  api.create.mockImplementation(async (input) => {
    rows.push({ ...input, id: "first", slugId: "first" });
  });
  const first = openDatabase(true, "first-db");
  expect(
    await screen.findByRole("columnheader", { name: "Name" }),
  ).toBeTruthy();
  expect(screen.queryByRole("columnheader", { name: "Status" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "New" }));
  fireEvent.change(screen.getByLabelText("Record title"), {
    target: { value: "Only in the first database" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  await screen.findByRole("link", { name: "Only in the first database" });
  first.unmount();
  openDatabase(true, "second-db");
  await screen.findByRole("columnheader", { name: "Name" });
  expect(screen.queryByRole("link")).toBeNull();
  expect(api.properties).toHaveBeenCalledWith("parent", "second-db");
  expect(api.list).toHaveBeenCalledWith({
    pageId: "parent",
    blockId: "second-db",
  });
});

it("renames the primary column and edits the linked record page title", async () => {
  let name = "Name",
    title = "Draft";
  api.list.mockImplementation(async () => ({
    pages: [{ items: [{ id: "r", slugId: "r", title, canEdit: true }] }],
  }));
  api.properties.mockImplementation(async () => ({
    titleProperty: { id: "db", name, kind: "text", options: [], revision: 1 },
    properties: [],
    cells: [],
  }));
  api.post.mockImplementation(async (_path, input) => {
    name = input.name;
  });
  api.update.mockImplementation(async (input) => {
    title = input.title;
  });
  openDatabase(true, "db");
  fireEvent.click(await screen.findByRole("button", { name: "Name" }));
  const panel = within(await screen.findByRole("dialog"));
  expect(panel.queryByText("Change type")).toBeNull();
  expect(panel.queryByText("Delete column")).toBeNull();
  fireEvent.change(panel.getByLabelText("Column name"), {
    target: { value: "Program" },
  });
  fireEvent.click(panel.getByRole("button", { name: "Save column" }));
  await screen.findByRole("button", { name: "Program" });
  expect(api.post).toHaveBeenCalledWith(
    "/team-databases/save-property",
    expect.objectContaining({
      id: "db",
      blockId: "db",
      kind: "text",
      name: "Program",
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Rename page Draft" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Program" }), {
    target: { value: "New title" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("link", { name: "New title" })).toBeTruthy();
  expect(api.update).toHaveBeenCalledWith({ pageId: "r", title: "New title" });
});

it("creates a card with its typed group value in the same request", async () => {
  api.list.mockResolvedValue({ pages: [] });
  api.properties.mockResolvedValue({
    properties: [
      {
        id: "tags",
        name: "Tags",
        kind: "multi-select",
        options: ["Swiss"],
        revision: 2,
      },
    ],
    cells: [],
  });
  openDatabase(true, "funding", "tags");
  fireEvent.click(await screen.findByRole("button", { name: "Board" }));
  const lane = within(await screen.findByRole("region", { name: "Swiss" }));
  fireEvent.click(lane.getByRole("button", { name: "New page" }));
  fireEvent.change(lane.getByLabelText("Record title"), {
    target: { value: "Grant" },
  });
  fireEvent.click(lane.getByRole("button", { name: "Add" }));
  await waitFor(() =>
    expect(api.create).toHaveBeenCalledWith({
      parentPageId: "parent",
      spaceId: "space",
      teamDatabaseId: "funding",
      title: "Grant",
      initialCell: { id: "tags", revision: 2, value: ["Swiss"] },
    }),
  );
});

it("saves a named draft once when switching lanes and leaves the next input focused", async () => {
  api.list.mockResolvedValue({ pages: [] });
  api.properties.mockResolvedValue({
    properties: [
      {
        id: "stage",
        kind: "select",
        name: "Stage",
        revision: 1,
        options: ["Accepted", "Applied"],
      },
    ],
    cells: [],
  });
  let finishSave: () => void;
  api.create.mockReturnValue(
    new Promise<void>((resolve) => {
      finishSave = resolve;
    }),
  );
  openDatabase(true, "funding", "stage");
  fireEvent.click(await screen.findByRole("button", { name: "Board" }));
  const accepted = within(
    await screen.findByRole("region", { name: "Accepted" }),
  );
  const applied = within(screen.getByRole("region", { name: "Applied" }));
  const firstTrigger = accepted.getByRole("button", { name: "New page" });
  fireEvent.click(firstTrigger);
  const first = accepted.getByRole("textbox", { name: "Record title" });
  expect(document.activeElement).toBe(first);
  expect(first.closest("form").nextElementSibling).toBe(firstTrigger);
  expect(accepted.getByText("1")).toBeTruthy();
  fireEvent.change(first, { target: { value: "  Microsoft for Startups  " } });
  fireEvent.click(first);
  fireEvent.click(
    accepted.getByRole("button", { name: "Add page to Accepted" }),
  );
  expect(document.activeElement).toBe(first);
  expect(api.create).not.toHaveBeenCalled();

  const nextTrigger = applied.getByRole("button", {
    name: "Add page to Applied",
  });
  fireEvent.click(nextTrigger);
  const second = applied.getByRole("textbox", { name: "Record title" });
  expect(screen.getAllByLabelText("Record title")).toHaveLength(1);
  expect(document.activeElement).toBe(second);
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(api.create).toHaveBeenCalledWith({
    parentPageId: "parent",
    spaceId: "space",
    teamDatabaseId: "funding",
    title: "Microsoft for Startups",
    initialCell: { id: "stage", revision: 1, value: "Accepted" },
  });
  finishSave();
  await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  expect(document.activeElement).toBe(second);
  fireEvent.change(second, { target: { value: "Discard this" } });
  fireEvent.keyDown(second, { key: "Escape" });
  expect(document.activeElement).toBe(nextTrigger);
  expect(screen.queryByLabelText("Record title")).toBeNull();
  expect(api.create).toHaveBeenCalledTimes(1);
});

it("dismisses a blank draft and restores a failed click-away save for retry", async () => {
  api.list.mockResolvedValue({ pages: [] });
  api.create
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce({});
  openDatabase();
  const add = await screen.findByRole("button", { name: "New" });
  fireEvent.click(add);
  const first = within(screen.getByRole("table")).getByRole("textbox", {
    name: "Record title",
  });
  fireEvent.change(first, { target: { value: "   " } });
  fireEvent.click(document.body);
  expect(screen.queryByLabelText("Record title")).toBeNull();
  expect(api.create).not.toHaveBeenCalled();

  fireEvent.click(add);
  fireEvent.change(screen.getByLabelText("Record title"), {
    target: { value: "Grant" },
  });
  fireEvent.click(document.body);
  expect(screen.queryByLabelText("Record title")).toBeNull();
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  fireEvent.click(add);
  const retry = screen.getByRole<HTMLInputElement>("textbox", {
    name: "Record title",
  });
  expect(retry.value).toBe("Grant");
  fireEvent.submit(retry.form);
  await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  expect(api.create).toHaveBeenCalledTimes(2);
  expect(api.create.mock.calls[1]).toEqual(api.create.mock.calls[0]);
  expect(document.activeElement).toBe(add);
});

it("uses the saved date format in the table and on cards while keeping the UTC cell value", async () => {
  const deadline = {
    id: "date",
    kind: "date",
    name: "Deadline",
    options: [],
    revision: 1,
  };
  const instant = "2026-11-30T12:30:00.000Z";
  let settings = { dateFormat: "%Y/%m/%d", timeFormat: "" };
  api.list.mockResolvedValue({
    pages: [
      { items: [{ id: "r", slugId: "r", title: "Grant", canEdit: true }] },
    ],
  });
  api.properties.mockImplementation(async () => ({
    properties: [{ ...deadline, settings }],
    cells: [{ recordId: "r", propertyId: "date", value: instant }],
  }));
  api.post.mockImplementation(async (_url, input) => {
    settings = input.settings;
  });
  openDatabase(true, "funding");
  fireEvent.click(await screen.findByRole("button", { name: "Deadline" }));
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("Date format"), {
    target: { value: "%d/%m/%Y" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Save column" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const rendered = screen.getByRole("button", {
    name: "Deadline · Grant",
  }).textContent;
  expect(rendered).toMatch(/^\d{2}\/\d{2}\/2026$/);
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(api.post).toHaveBeenCalledWith(
    "/team-databases/save-property",
    expect.objectContaining({
      settings: { dateFormat: "%d/%m/%Y", timeFormat: "" },
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Board" }));
  expect(
    screen.getByText("Deadline", { selector: "dt" }).nextElementSibling
      ?.textContent,
  ).toBe(rendered);
});

const targetPageId = "442c079a-7b67-47a2-944a-b737d8c6b3be";
const targetBlockId = "d0aa8051-5d59-40bd-af34-d77ee94f14a2";
const relation = {
  id: "00ae9a7e-29ab-45bb-a389-a18491892f7c",
  name: "Accounts",
  kind: "relation",
  options: [],
  revision: 1,
  settings: { targetPageId, targetBlockId },
};
const revenue = {
  id: "f5e139ec-a055-4125-91b5-fb2cbab38539",
  name: "Revenue",
  kind: "number",
};

it("waits for a target table before saving a single-record relation from the header", async () => {
  api.list.mockResolvedValue({ pages: [] });
  api.post.mockResolvedValue({
    data: {
      tables: [
        { pageId: targetPageId, blockId: targetBlockId, label: "Companies" },
      ],
    },
  });
  openDatabase();
  fireEvent.click(await screen.findByRole("button", { name: "Add column" }));
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.change(screen.getByLabelText("Column name"), {
    target: { value: relation.name },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Relation" }));
  await dialog.findByRole("option", { name: "Companies" });
  expect(
    dialog.getByRole<HTMLButtonElement>("button", { name: "Save column" })
      .disabled,
  ).toBe(true);
  fireEvent.change(dialog.getByLabelText(/Target table/), {
    target: { value: targetPageId + "/" + targetBlockId },
  });
  fireEvent.click(dialog.getByLabelText("Allow multiple records"));
  fireEvent.click(dialog.getByRole("button", { name: "Save column" }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      "/team-databases/save-property",
      expect.objectContaining({
        name: relation.name,
        kind: "relation",
        settings: { targetPageId, targetBlockId, relationLimit: 1 },
      }),
    ),
  );
});

it.each(["Lookup", "Rollup"])(
  "configures a %s using the selected relation's eligible target fields",
  async (kind) => {
    api.list.mockResolvedValue({ pages: [] });
    api.properties.mockResolvedValue({ properties: [relation], cells: [] });
    api.post.mockResolvedValue({
      data: {
        properties: [
          { id: targetBlockId, kind: "text", name: "Company name" },
          revenue,
          { id: "formula", kind: "formula", name: "Equation" },
        ],
      },
    });
    openDatabase();
    fireEvent.click(await screen.findByRole("button", { name: "Add column" }));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(screen.getByLabelText("Column name"), {
      target: { value: "Totals" },
    });
    fireEvent.click(dialog.getByRole("button", { name: kind }));
    fireEvent.change(dialog.getByLabelText(/Relation property/), {
      target: { value: relation.id },
    });
    if (kind === "Rollup") {
      expect(dialog.queryByLabelText(/Target property/)).toBeNull();
      fireEvent.change(dialog.getByLabelText("Calculation"), {
        target: { value: "sum" },
      });
    }
    await dialog.findByRole("option", { name: "Revenue" });
    expect(!!dialog.queryByRole("option", { name: "Company name" })).toBe(
      kind === "Lookup",
    );
    expect(dialog.queryByRole("option", { name: "Equation" })).toBeNull();
    expect(api.post).toHaveBeenCalledWith("/team-databases/model-fields", {
      pageId: "parent",
      blockId: "parent",
      targetPageId,
      targetBlockId,
    });
    fireEvent.change(dialog.getByLabelText(/Target property/), {
      target: { value: revenue.id },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Save column" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        "/team-databases/save-property",
        expect.objectContaining({
          kind: kind.toLowerCase(),
          settings: {
            relationPropertyId: relation.id,
            targetPropertyId: revenue.id,
            ...(kind === "Rollup" && { operation: "sum" }),
          },
        }),
      ),
    );
  },
);

it("links records across searches and spaces, and shows read-only computed values in both views", async () => {
  const first = {
    id: "77898229-b71c-4443-a018-2e5b7df901a6",
    title: "North",
    slugId: "abcd",
    spaceSlug: "sales",
  };
  const second = {
    id: "7e5d4ce2-20df-48e1-b686-7d544b5d2865",
    title: "South",
    slugId: "efgh",
    spaceSlug: "sales",
  };
  const third = {
    id: "c2436d49-cdd0-48f6-8972-ac2dd1426a97",
    title: "West",
    slugId: "ijkl",
    spaceSlug: "sales",
  };
  const records = [first, second, third];
  let links = [first.id];
  api.list.mockResolvedValue({
    pages: [
      { items: [{ id: "r", slugId: "r", title: "Deal", canEdit: true }] },
    ],
  });
  api.properties.mockImplementation(async () => ({
    properties: [
      relation,
      { id: "regions", kind: "lookup", name: "Regions" },
      { id: "total", kind: "rollup", name: "Total" },
    ],
    linkedRecords: Object.fromEntries(
      records.filter((r) => links.includes(r.id)).map((r) => [r.id, r]),
    ),
    cells: [
      { recordId: "r", propertyId: relation.id, value: links },
      { recordId: "r", propertyId: "regions", value: ["Spain", "France"] },
      { recordId: "r", propertyId: "total", value: 0 },
    ],
  }));
  api.post.mockImplementation(async (path, body) => {
    if (path === "/team-databases/model-records")
      return {
        data: {
          records: body.search
            ? records.filter((r) => r.title.toLowerCase().includes(body.search))
            : [first],
        },
      };
    links = body.value;
  });
  openDatabase(true, "db", relation.id);
  const link = await screen.findByRole("link", { name: first.title });
  expect(link.getAttribute("href")).toBe("/s/sales/p/north-abcd");
  expect(screen.getByText("Spain, France")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Regions · Deal" })).toBeNull();
  expect(screen.getByRole("cell", { name: "0" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Accounts · Deal" }));
  const search = screen.getByPlaceholderText("Search records");
  fireEvent.change(search, { target: { value: "sou" } });
  fireEvent.click(await screen.findByRole("option", { name: second.title }));
  fireEvent.change(search, { target: { value: "west" } });
  const west = await screen.findByRole("option", { name: third.title });
  expect(screen.getByText(second.title)).toBeTruthy();
  fireEvent.click(west);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByRole("link", { name: second.title });
  expect(api.post).toHaveBeenCalledWith("/team-databases/set-cell", {
    pageId: "parent",
    blockId: "db",
    recordId: "r",
    id: relation.id,
    revision: 1,
    previous: [first.id],
    value: [first.id, second.id, third.id],
  });
  fireEvent.click(screen.getByRole("button", { name: "Board" }));
  const lane = within(screen.getByRole("region", { name: "All pages" }));
  expect(
    lane.getByRole("link", { name: second.title }).getAttribute("href"),
  ).toBe("/s/sales/p/south-efgh");
  expect(
    lane.getByText("Regions", { selector: "dt" }).nextElementSibling
      ?.textContent,
  ).toBe("Spain, France");
  expect(
    lane.getByText("Total", { selector: "dt" }).nextElementSibling?.textContent,
  ).toBe("0");
  expect(lane.queryByLabelText("Move Deal")).toBeNull();
  fireEvent.click(lane.getByRole("button", { name: "New page" }));
  fireEvent.change(lane.getByLabelText("Record title"), {
    target: { value: "New deal" },
  });
  fireEvent.click(lane.getByRole("button", { name: "Add" }));
  await waitFor(() =>
    expect(api.create).toHaveBeenCalledWith({
      parentPageId: "parent",
      spaceId: "space",
      teamDatabaseId: "db",
      title: "New deal",
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "View settings" }));
  expect(
    within(await screen.findByLabelText("Group by"))
      .getAllByRole("option")
      .map((o) => o.textContent),
  ).toEqual(["None", "Name"]);
});

it("replaces the linked record in a single-record relation, then clears it", async () => {
  const first = {
    id: "c791df95-16f3-4f66-97a3-2d59259febeb",
    title: "North",
    slugId: "n",
    spaceSlug: "sales",
  };
  const second = {
    id: "e9559154-d2a3-486e-b745-447d50566efc",
    title: "East",
    slugId: "e",
    spaceSlug: "sales",
  };
  const linkedRecords = { [first.id]: first, [second.id]: second };
  let links = [first.id];
  api.list.mockResolvedValue({
    pages: [
      { items: [{ id: "r", slugId: "r", title: "Deal", canEdit: true }] },
    ],
  });
  api.properties.mockImplementation(async () => ({
    properties: [
      { ...relation, settings: { ...relation.settings, relationLimit: 1 } },
    ],
    linkedRecords,
    cells: [{ recordId: "r", propertyId: relation.id, value: links }],
  }));
  api.post.mockImplementation(async (path, body) => {
    if (path === "/team-databases/model-records")
      return { data: { records: [first, second] } };
    links = body.value;
  });
  openDatabase();
  fireEvent.click(
    await screen.findByRole("button", { name: "Accounts · Deal" }),
  );
  const search = screen.getByPlaceholderText("Search records");
  fireEvent.change(search, { target: { value: "east" } });
  fireEvent.click(await screen.findByRole("option", { name: second.title }));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByRole("link", { name: second.title });
  expect(links).toEqual([second.id]);
  expect(screen.queryByRole("link", { name: first.title })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Accounts · Deal" }));
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith(
      "/team-databases/set-cell",
      expect.objectContaining({ previous: [second.id], value: null }),
    ),
  );
  expect(screen.queryByRole("link", { name: second.title })).toBeNull();
});

it("keeps a named grid's filter separate and shows the same wiki records in both views", async () => {
  api.list.mockResolvedValue({
    pages: [
      {
        items: [
          { id: "a", slugId: "a", title: "City grant" },
          { id: "b", slugId: "b", title: "Seed grant" },
        ],
      },
    ],
  });
  openDatabase();
  fireEvent.click(await screen.findByRole("button", { name: "Add view" }));
  const dialog = within(screen.getByRole("dialog", { name: "Add view" }));
  fireEvent.change(dialog.getByRole("textbox", { name: /View name/ }), {
    target: { value: "City funding" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Create view" }));
  expect(
    (await screen.findByRole("button", { name: "City funding" })).getAttribute(
      "aria-pressed",
    ),
  ).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Filter" }));
  const filter = within(await screen.findByRole("dialog", { name: "Filter" }));
  fireEvent.change(filter.getByRole("textbox"), { target: { value: "City" } });
  fireEvent.click(filter.getByRole("button", { name: "Apply" }));
  await waitFor(() =>
    expect(screen.queryByRole("link", { name: "Seed grant" })).toBeNull(),
  );
  const grant = screen
    .getByRole("link", { name: "City grant" })
    .getAttribute("href");
  fireEvent.click(screen.getByRole("button", { name: "Table" }));
  expect(await screen.findByRole("link", { name: "Seed grant" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "City funding" }));
  expect(screen.queryByRole("link", { name: "Seed grant" })).toBeNull();
  expect(
    screen.getByRole("link", { name: "City grant" }).getAttribute("href"),
  ).toBe(grant);
  expect(api.create).not.toHaveBeenCalled();
});

it("searches column types from the heading and creates an inline draft from the grid footer", async () => {
  api.list.mockResolvedValue({ pages: [{ items: [] }] });
  openDatabase();
  fireEvent.click(await screen.findByRole("button", { name: "Add column" }));
  const dialog = within(
    await screen.findByRole("dialog", { name: "Add column" }),
  );
  fireEvent.change(dialog.getByLabelText("Search field types"), {
    target: { value: "roll" },
  });
  expect(dialog.getByRole("button", { name: "Rollup" })).toBeTruthy();
  expect(dialog.queryByRole("button", { name: "Number" })).toBeNull();
  fireEvent.keyDown(dialog.getByLabelText("Search field types"), {
    key: "Escape",
  });
  fireEvent.click(screen.getByRole("button", { name: "New record" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Record title" }), {
    target: { value: "Grant" },
  });
  fireEvent.click(screen.getByRole("columnheader", { name: "Row number" }));
  await waitFor(() =>
    expect(api.create).toHaveBeenCalledWith({
      spaceId: "space",
      parentPageId: "parent",
      title: "Grant",
    }),
  );
  expect(screen.queryByRole("textbox", { name: "Record title" })).toBeNull();
});
