import { act, renderHook } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { expect, it } from "vitest";
import type { PropsWithChildren } from "react";
import { currentUserAtom } from "@/features/user/atoms/current-user-atom";
import type { ICurrentUser } from "@/features/user/types/user.types";
import { useRememberSpacePage, useSpaceDestination } from "./last-space-page";

it("resumes each space for the current user and forgets an unavailable last page", () => {
  const store = createStore();
  const signIn = (id: string) =>
    store.set(currentUserAtom, { user: { id } } as ICurrentUser);
  signIn("one");
  const wrapper = ({ children }: PropsWithChildren) => (
    <Provider store={store}>{children}</Provider>
  );
  const space = { id: "a", slug: "first" };
  const { result, rerender } = renderHook(
    ({ owner, page, unavailable }) => {
      useRememberSpacePage(owner, page, unavailable);
      return useSpaceDestination();
    },
    {
      wrapper,
      initialProps: { owner: "a", page: "page1", unavailable: false },
    },
  );

  rerender({ owner: "a", page: "page3", unavailable: false });
  rerender({ owner: "b", page: "page2", unavailable: false });
  expect(result.current(space)).toBe("/s/first/p/page3");
  expect(result.current({ id: "b", slug: "second" })).toBe("/s/second/p/page2");
  act(() => signIn("two"));
  expect(result.current(space)).toBe("/s/first");
  rerender({ owner: "a", page: "page3", unavailable: true });
  act(() => signIn("one"));
  expect(result.current(space)).toBe("/s/first");
});
