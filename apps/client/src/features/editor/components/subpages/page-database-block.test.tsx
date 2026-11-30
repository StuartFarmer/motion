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
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { IPage } from "@/features/page/types/page.types";
import { PageDatabase } from "./page-database-block";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  properties: vi.fn(),
  post: vi.fn(),
}));
vi.mock("@/lib/api-client", () => ({ default: { post: api.post } }));
vi.mock("./database-properties", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./database-properties")>()),
  getDatabaseProperties: () =>
    api.properties() ?? Promise.resolve({ properties: [], cells: [] }),
}));
vi.mock("@/features/page/services/page-service", () => ({
  getAllSidebarPages: api.list,
  updatePage: api.update,
}));
vi.mock("@/features/page/queries/page-query", () => ({
  useCreatePageMutation: () => ({ mutateAsync: api.create, isPending: false }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, vars?: { title: string }) =>
      key.replace("{{title}}", vars?.title ?? ""),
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

function openDatabase(editable = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MantineProvider env="test">
          <PageDatabase
            pageId="parent"
            spaceId="space"
            defaultLayout="table"
            editable={editable}
          />
        </MantineProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("creates one page, moves its card, and reads its new status in a fresh table", async () => {
  const records: Partial<IPage>[] = [];
  api.list.mockImplementation(async () => ({
    pages: [{ items: structuredClone(records) }],
  }));
  api.create.mockImplementation(async (input) => {
    records.push({ ...input, id: "record", slugId: "task", canEdit: true });
  });
  api.update.mockImplementation(async ({ pageId, recordStatus }) => {
    const record = records.find((row) => row.id === pageId);
    if (!record) throw new Error("Unknown record");
    record.recordStatus = recordStatus;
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
    recordStatus: "todo",
  });
  fireEvent.click(screen.getByRole("button", { name: "Board" }));
  const card = within(screen.getByRole("region", { name: "To do" }))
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
  const target = screen.getByRole("region", { name: "Done" });
  fireEvent.dragOver(target, { dataTransfer });
  expect(target.getAttribute("data-over")).toBe("true");
  expect(within(target).getByText("Draft").getAttribute("aria-hidden")).toBe(
    "true",
  );
  fireEvent.dragEnd(card);
  expect(target.hasAttribute("data-over")).toBe(false);
  expect(api.update).not.toHaveBeenCalled();
  fireEvent.dragStart(card, { dataTransfer });
  fireEvent.dragOver(target, { dataTransfer });
  fireEvent.drop(target, {
    dataTransfer,
  });
  await waitFor(() =>
    expect(
      within(screen.getByRole("region", { name: "Done" }))
        .getByRole("link")
        .getAttribute("href"),
    ).toBe(url),
  );
  expect(api.update).toHaveBeenCalledWith({
    pageId: "record",
    recordStatus: "done",
  });

  table.unmount();
  openDatabase(false);
  const row = (await screen.findByRole("link", { name: "Draft" })).closest(
    "tr",
  );
  expect(within(row).getByText("Done")).toBeTruthy();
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
  expect(await screen.findByText("Estimate · 0")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Add column" })).toBeNull();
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
  fireEvent.change(dialog.getByLabelText("Choices (one per line)"), {
    target: { value: "High\nLow" },
  });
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
  api.post.mockResolvedValue({});
  openDatabase();
  fireEvent.click(await screen.findByRole("button", { name: "Budget" }));
  const panel = within(await screen.findByRole("dialog"));
  expect(panel.queryByRole("button", { name: "Number" })).toBeNull();
  fireEvent.click(panel.getByRole("button", { name: /Change type/ }));
  fireEvent.click(panel.getByRole("button", { name: "Number" }));
  fireEvent.click(panel.getByRole("button", { name: "Save column" }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith("/team-databases/save-property", {
      ...column,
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
