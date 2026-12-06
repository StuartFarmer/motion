import { useEffect } from "react";
import { useAtom, useAtomValue } from "jotai";
import { atomWithStorage, createJSONStorage } from "jotai/utils";
import { userAtom } from "@/features/user/atoms/current-user-atom";
import { getSpaceUrl } from "@/lib/config";

const lastPageAtom = atomWithStorage<Record<string, string>>(
  "last-space-pages",
  {},
  createJSONStorage<Record<string, string>>(),
  { getOnInit: true },
);

export function useRememberSpacePage(
  spaceId: string,
  pageSlugId?: string | null,
  unavailable = false,
) {
  const user = useAtomValue(userAtom);
  const [, setLastPage] = useAtom(lastPageAtom);
  useEffect(() => {
    if (!user || !spaceId || pageSlugId === undefined) return;
    const key = user.id + "/" + spaceId;
    setLastPage((pages) => {
      if (unavailable || pageSlugId === null) {
        if (!pages[key] || (unavailable && pages[key] !== pageSlugId))
          return pages;
        const { [key]: removed, ...remaining } = pages;
        return remaining;
      }
      return pages[key] === pageSlugId
        ? pages
        : { ...pages, [key]: pageSlugId };
    });
  }, [user?.id, spaceId, pageSlugId, unavailable, setLastPage]);
}

export function useSpaceDestination() {
  const user = useAtomValue(userAtom);
  const pages = useAtomValue(lastPageAtom);

  return (space: { id: string; slug: string }) => {
    const page = user && pages[user.id + "/" + space.id];
    const url = getSpaceUrl(space.slug);
    return page ? url + "/p/" + encodeURIComponent(page) : url;
  };
}
