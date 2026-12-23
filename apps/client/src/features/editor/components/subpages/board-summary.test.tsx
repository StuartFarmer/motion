import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { formatNumber, type RecordProperty } from "@docmost/editor-ext";
import type { IPage } from "@/features/page/types/page.types";
import { DatabaseBoard } from "./database-board";
import { BoardSummaryControl, type BoardSummary } from "./board-summary";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, vars?: { field?: string }) =>
      key.replace("{{field}}", vars?.field ?? ""),
  }),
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
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

it("summarizes the records in each stack using the saved field format and excludes blanks from averages", () => {
  const cost: RecordProperty<"number"> = {
    id: "cost",
    name: "Cost",
    kind: "number",
    options: [],
    revision: 1,
    settings: { numberFormat: "EUR", decimalPlaces: 2 },
  };
  const stage: RecordProperty<"select"> = {
    id: "stage",
    name: "Stage",
    kind: "select",
    options: ["Open", "Done", "Draft"],
    revision: 1,
  };
  const records = ["A", "B", "C", "D"].map(
    (id) => ({ id, title: id }) as IPage,
  );
  const values = new Map<string, number>([
    ["A", 12],
    ["B", 0],
    ["D", 0],
  ]);
  const changed = vi.fn();
  function View() {
    const [summary, setSummary] = useState<BoardSummary>();
    return (
      <>
        <BoardSummaryControl
          properties={[stage, cost]}
          summary={summary}
          onSummaryChange={(s) => {
            changed(s);
            setSummary(s);
          }}
        />
        <DatabaseBoard
          records={records}
          properties={[cost]}
          group={stage}
          summary={summary}
          editable={false}
          colorFor={(r) => (r.id === "A" ? "blue" : undefined)}
          valueOf={(r) => (r.id === "D" ? "Done" : "Open")}
          cellValue={(r) => values.get(r.id) ?? null}
          recordLink={(r) => <a href={"#" + r.id}>{r.title}</a>}
          formId="draft"
          draftForm={null}
          save={vi.fn()}
          refresh={vi.fn()}
        />
      </>
    );
  }
  render(
    <MantineProvider env="test">
      <QueryClientProvider client={new QueryClient()}>
        <View />
      </QueryClientProvider>
    </MantineProvider>,
  );
  const open = within(screen.getByRole("region", { name: "Open" }));
  const done = within(screen.getByRole("region", { name: "Done" }));
  const draft = within(screen.getByRole("region", { name: "Draft" }));
  expect(
    open
      .getByRole("link", { name: "A" })
      .closest("[data-color]")
      ?.getAttribute("data-color"),
  ).toBe("blue");
  expect(
    open
      .getByRole("link", { name: "B" })
      .closest("[draggable]")
      ?.hasAttribute("data-color"),
  ).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Summarize" }));
  const field = screen.getByRole("combobox", { name: "Summary field" });
  expect(within(field).queryByRole("option", { name: "Stage" })).toBeNull();
  fireEvent.change(field, { target: { value: "cost" } });
  expect(changed).toHaveBeenLastCalledWith({ field: "cost", operation: "sum" });
  expect(open.getByText("Sum of Cost").nextElementSibling?.textContent).toBe(
    formatNumber(12, cost.settings),
  );
  expect(draft.getByText("Sum of Cost").nextElementSibling?.textContent).toBe(
    "—",
  );
  fireEvent.change(screen.getByRole("combobox", { name: "Calculation" }), {
    target: { value: "average" },
  });
  expect(
    open.getByText("Average of Cost").nextElementSibling?.textContent,
  ).toBe(formatNumber(6, cost.settings));
  expect(
    done.getByText("Average of Cost").nextElementSibling?.textContent,
  ).toBe(formatNumber(0, cost.settings));
  expect(
    draft.getByText("Average of Cost").nextElementSibling?.textContent,
  ).toBe("—");
  fireEvent.change(field, { target: { value: "" } });
  expect(changed).toHaveBeenLastCalledWith(undefined);
  expect(open.queryByText("Average of Cost")).toBeNull();
});
