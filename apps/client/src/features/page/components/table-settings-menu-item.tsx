import { Menu } from "@mantine/core";
import { IconSettings } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";

export function TableSettingsMenuItem({ path }: { path: string }) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <Menu.Item
      leftSection={<IconSettings size={16} />}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const current = path === location.pathname;
        const params = new URLSearchParams(current ? location.search : "");
        params.set("tableSettings", "1");
        navigate(
          {
            pathname: path,
            search: params.toString(),
            hash: current ? location.hash : "",
          },
          { replace: current, preventScrollReset: current },
        );
      }}
    >
      {t("Table settings")}
    </Menu.Item>
  );
}
