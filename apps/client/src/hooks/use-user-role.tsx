import { useAtom } from "jotai";
import { UserRole } from "@/lib/types.ts";
import { currentUserAtom } from "@/features/user/atoms/current-user-atom.ts";

export const useUserRole = () => {
  const [currentUser] = useAtom(currentUserAtom);

  const isAdmin =
    currentUser?.user?.role === UserRole.ADMIN ||
    currentUser?.user?.role === UserRole.OWNER;

  const isOwner = currentUser?.user?.role === UserRole.OWNER;
  const canCreateProjects = isOwner && currentUser.user.id === currentUser.workspace?.projectOwnerId;

  const isMember = currentUser?.user?.role === UserRole.MEMBER;

  const isSpaceGuest = currentUser?.user?.isSpaceGuest === true;

  return { isAdmin, isOwner, isMember, isSpaceGuest, canCreateProjects };
};

export default useUserRole;
