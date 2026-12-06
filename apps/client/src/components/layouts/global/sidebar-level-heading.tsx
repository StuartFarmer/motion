import type { ReactNode } from "react";
import { ActionIcon, Group, Text } from "@mantine/core";
import { IconChevronLeft } from "@tabler/icons-react";
import { Link } from "react-router-dom";
import { useSetAtom } from "jotai";
import { mobileSidebarAtom } from "./hooks/atoms/sidebar-atom";

export function SidebarLevelHeading({
  to,
  backLabel,
  icon,
  title,
  children,
}: {
  to: string;
  backLabel: string;
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  const setMobileOpened = useSetAtom(mobileSidebarAtom);
  return (
    <Group gap={6} wrap="nowrap" mih={32}>
      <ActionIcon
        component={Link}
        to={to}
        variant="subtle"
        color="gray"
        aria-label={backLabel}
        title={backLabel}
        onClick={() => setMobileOpened(false)}
      >
        <IconChevronLeft size={18} />
      </ActionIcon>
      {icon}
      <Text component="h2" size="sm" fw={600} truncate>
        {title}
      </Text>
      {children}
    </Group>
  );
}
