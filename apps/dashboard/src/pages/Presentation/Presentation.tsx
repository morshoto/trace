import type { ShareProjection } from "@trace-internal/sdk";
import { meeting } from "../../meeting.js";
import styles from "./Presentation.module.scss";

export type PresentationProps = {
  locale: "en" | "ja";
  projection?: ShareProjection<"presentation">;
};
export function Presentation({ locale, projection }: PresentationProps) {
  const m = meeting[locale];
  return (
    <main className={styles.sheet}>
      <h1>{m.presentation}</h1>
      {projection?.items.length ? (
        <div>
          {projection.items.map(({ topic, question }, index) => (
            <article key={index}>
              <h2>{topic}</h2>
              <p>{question}</p>
            </article>
          ))}
        </div>
      ) : (
        <p role="status">{m.closed}</p>
      )}
    </main>
  );
}
