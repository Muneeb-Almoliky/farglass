import type { RefObject } from "react";
import { PhoneIcon } from "./icons";
import styles from "./Stage.module.css";

interface StageProps {
  stageRef: RefObject<HTMLDivElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  streaming: boolean;
}

// React only mounts the canvas: the decoder paints to it and fitCanvas() in
// App.tsx sizes it, both directly.
export function Stage({ stageRef, canvasRef, streaming }: StageProps) {
  return (
    <div className={styles.stage} ref={stageRef}>
      <canvas
        ref={canvasRef}
        tabIndex={0}
        className={streaming ? `${styles.screen} ${styles.live}` : styles.screen}
      />
      {!streaming && (
        <div className={styles.placeholder}>
          <div className={styles.phoneIcon}><PhoneIcon size={48} /></div>
          <p>
            Plug in an Android phone with USB debugging enabled,<br />
            then click its name in the sidebar to start mirroring.
          </p>
        </div>
      )}
    </div>
  );
}
