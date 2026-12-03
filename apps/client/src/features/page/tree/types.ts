import type { DatabaseLayout } from "@docmost/editor-ext";

export type SpaceTreeNode = {
  id: string;
  slugId: string;
  name: string;
  icon?: string;
  coverPhoto?: string | null;
  position: string;
  spaceId: string;
  parentPageId: string;
  hasChildren: boolean;
  isBase?: boolean;
  isFullPageTable?: boolean;
  canEdit?: boolean;
  tableView?: { blockId: string; id: string; layout: DatabaseLayout };
  children: SpaceTreeNode[];
};
