import { atom } from "jotai";
import { atomWithStorage, createJSONStorage } from "jotai/utils";
import { userAtom } from "@/features/user/atoms/current-user-atom";

export type OpenMap = Record<string, boolean>;
type UserTrees = Record<string, OpenMap>;

const stored = atomWithStorage<UserTrees>(
  "open-page-tree-nodes",
  {},
  createJSONStorage<UserTrees>(),
  { getOnInit: true },
);
const temporary = atom<OpenMap>({});

export const openTreeNodesAtom = atom(
  (get) => {
    const user = get(userAtom);
    return user ? (get(stored)[user.id] ?? {}) : get(temporary);
  },
  (get, set, update: OpenMap | ((prev: OpenMap) => OpenMap)) => {
    const user = get(userAtom);
    if (!user) return set(temporary, update);
    set(stored, (users) => ({
      ...users,
      [user.id]:
        typeof update === "function" ? update(users[user.id] ?? {}) : update,
    }));
  },
);
