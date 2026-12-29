import styles from "./NotFound.module.scss";

export type NotFoundProps = { label?: string };

export function NotFound({ label = "Return to overview" }: NotFoundProps) {
  return (
    <a className={styles.recovery} href="#overview">
      {label}
    </a>
  );
}
