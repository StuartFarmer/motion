import { MantineProvider } from "@mantine/core";
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { createStore, Provider } from "jotai";
import { currentUserAtom } from "@/features/user/atoms/current-user-atom";
import type { ICurrentUser } from "@/features/user/types/user.types";
import { queryClient } from "@/main.tsx";
import PageHeaderMenu from "./page-header-menu";

vi.mock("@/main.tsx", async () => {
  const { QueryClient } = await import("@tanstack/react-query");
  return { queryClient: new QueryClient() };
});

beforeAll(() => {
  onlineManager.setOnline(false);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(cleanup);

afterAll(() => {
  queryClient.clear();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

function renderHeader(fullPage = false) {
  queryClient.setQueryData(["pages", "archivednotes"], {
    id: "page-id",
    slugId: "archivednotes",
    title: "Archived notes",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastUpdatedBy: null,
    content: {
      type: "doc",
      content: [{ type: "subpages", attrs: { fullPage, layout: "table" } }],
    },
  });
  const store = createStore();
  store.set(currentUserAtom, { user: { id: "editor" } } as ICurrentUser);
  render(
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <MantineProvider env="test">
          <MemoryRouter initialEntries={["/archivednotes"]}>
            <Routes>
              <Route path="/:pageSlug" element={<PageHeaderMenu />} />
            </Routes>
          </MemoryRouter>
        </MantineProvider>
      </QueryClientProvider>
    </Provider>,
  );
}

it("opens a page with no recorded last editor", () => {
  renderHeader();
  expect(screen.getByRole("button", { name: "Page actions" })).toBeTruthy();
});

it.each([true, false])(
  "offers table details only for full-page tables (fullPage=%s)",
  async (fullPage) => {
    renderHeader(fullPage);
    fireEvent.click(
      screen.getByRole("button", {
        name: fullPage ? "Table actions" : "Page actions",
      }),
    );
    await screen.findByRole("menuitem", { name: "Copy link" });
    expect(!!screen.queryByRole("menuitem", { name: "Table settings" })).toBe(
      fullPage,
    );
    expect(!!screen.queryByRole("menuitem", { name: "Export" })).toBe(
      !fullPage,
    );
  },
);
