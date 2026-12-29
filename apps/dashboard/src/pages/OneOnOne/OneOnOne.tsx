import type { PrivateBriefing } from "@trace-internal/sdk";
import { useLocale } from "../../locale.js";
import styles from "./OneOnOne.module.scss";
export type OneOnOneProps = { draft: PrivateBriefing; back: () => void };
export function OneOnOne({ draft, back }: OneOnOneProps) {
  const { m, number } = useLocale();
  return (
    <section className={styles.page} aria-label={m.privateAgenda}>
      <header>
        <button type="button" onClick={back}>
          ← {m.toDecision}
        </button>
        <span>
          {draft.key.provider} · {draft.key.id} · {m.revision}{" "}
          {number(draft.key.revision)}
        </span>
      </header>
      <p>
        {m.privateAgenda} · {number(draft.items.length)}
      </p>
      <ol>
        {draft.items.map((item) => (
          <li key={item.decisionId}>
            <h2>{item.topic}</h2>
            <small>{m.suggestedQuestion}</small>
            <p>{item.question}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
