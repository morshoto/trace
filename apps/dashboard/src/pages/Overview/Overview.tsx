import type { ComponentProps } from "react";
import { Activity, demo } from "../../activity.js";
import styles from "./Overview.module.scss";

export type OverviewProps = {
  samples?: ComponentProps<typeof Activity>["samples"];
  local?: boolean;
};
export function Overview({ samples = demo, local = false }: OverviewProps) {
  return (
    <>
      {!local && <Activity samples={samples} />}
      <nav className={styles.actions} aria-label="Session navigation">
        <a href="#explorer">Session Explorer</a>
        {!local && (
          <>
            {" "}
            · <a href="#session">Open session sample</a>
          </>
        )}
      </nav>
    </>
  );
}
