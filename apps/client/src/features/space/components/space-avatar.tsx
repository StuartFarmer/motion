import { CustomAvatar } from "@/components/ui/custom-avatar";
import { AvatarIconType } from "@/features/attachments/types/attachment.types";
import type { ISpace } from "@/features/space/types/space.types";

export function SpaceAvatar({
  name,
  logo,
  icon,
  size = 20,
}: Pick<ISpace, "name" | "logo" | "icon"> & { size?: number }) {
  return (
    <CustomAvatar
      component="span"
      name={name}
      avatarUrl={logo}
      type={AvatarIconType.SPACE_ICON}
      color="initials"
      variant="filled"
      size={size}
      aria-hidden
      children={icon}
    />
  );
}
