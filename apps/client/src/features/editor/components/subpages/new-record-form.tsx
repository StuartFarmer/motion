import { IconCheck, IconFile } from "@tabler/icons-react";
import { useEffect, useEffectEvent, useRef } from "react";
import { useTranslation } from "react-i18next";
import styles from "./database.module.css";

type Props = {
  id: string;
  initialTitle: string;
  trigger: HTMLButtonElement;
  finish: (title: string) => void;
};

export function NewRecordForm({ id, initialTitle, trigger, finish }: Props) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);

  function done(save: boolean, returnFocus: boolean) {
    if (finished.current) return;
    finished.current = true;
    const title = save ? input.current.value.trim() : "";
    finish(title);
    if (returnFocus) trigger.focus({ preventScroll: true });
  }

  const outside = useEffectEvent((event: MouseEvent) => {
    const field = input.current;
    if (!field || event.target === field) return;
    const button =
      event.target instanceof Element && event.target.closest("button");
    if (
      button &&
      (field.form.contains(button) ||
        button.getAttribute("aria-controls") === id)
    )
      return;
    done(true, false);
  });

  useEffect(() => {
    const doc = input.current.ownerDocument;
    // Commit on click so removing the draft cannot move the target between press and release.
    doc.addEventListener("click", outside, true);
    return () => doc.removeEventListener("click", outside, true);
  }, []);

  return (
    <form
      id={id}
      className={styles.draftForm}
      onSubmit={(event) => {
        event.preventDefault();
        done(true, true);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          done(false, true);
        }
      }}
    >
      <IconFile size={17} stroke={1.6} aria-hidden="true" />
      <input
        ref={input}
        autoFocus
        autoComplete="off"
        defaultValue={initialTitle}
        aria-label={t("Record title")}
        placeholder={t("Type a name…")}
      />
      <button
        type="submit"
        className={styles.draftSubmit}
        aria-label={t("Add")}
        title={t("Add")}
      >
        <IconCheck size={16} aria-hidden="true" />
      </button>
    </form>
  );
}
