import { useLocale } from "../../locale.js";
import styles from "./NotFound.module.scss";

export type NotFoundProps = { label?: string };

export function NotFound({ label }: NotFoundProps) {
  const { m } = useLocale();
  return (
    <a className={styles.recovery} href="#overview">
      {label ?? m.recover}
    </a>
  );
}
