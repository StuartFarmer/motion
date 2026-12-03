import { updatePageData } from "../queries/page-query";
import type { IPage } from "../types/page.types";
import { useQueryEmit } from "@/features/websocket/use-query-emit";
import type { UpdateEvent } from "@/features/websocket/types";
import localEmitter from "@/lib/local-emitter";

export function usePublishPageTitle() {
  const emit = useQueryEmit();
  return (page: IPage) => {
    updatePageData(page);
    const event: UpdateEvent = {
      operation: "updateOne",
      spaceId: page.spaceId,
      entity: ["pages"],
      id: page.id,
      payload: {
        title: page.title,
        slugId: page.slugId,
        parentPageId: page.parentPageId,
        icon: page.icon,
      },
    };
    localEmitter.emit("message", event);
    emit(event);
  };
}
