import { useEffect, useRef } from "react";
import { setLogSink } from "../core/log";
import styles from "./LogPanel.module.css";

// A session logs continuously, so the panel is capped and the oldest lines are
// dropped in batches; trimming one line at a time would rewrite the whole
// string on every message.
const MAX_LINES = 2000;
const TRIM_TO = 1500;

// Log lines append straight to the <pre> instead of going through state: the
// panel is write-only and a long session logs far too often to re-render for.
export function LogPanel() {
  const pre = useRef<HTMLPreElement>(null);
  const lines = useRef(0);

  useEffect(() => {
    setLogSink((line) => {
      const el = pre.current;
      if (!el) return;
      el.textContent += `${line}\n`;
      if (++lines.current > MAX_LINES) {
        const kept = (el.textContent ?? "").split("\n").slice(-TRIM_TO);
        el.textContent = kept.join("\n");
        lines.current = kept.length;
      }
      el.scrollTop = el.scrollHeight;
    });
    return () => setLogSink(null);
  }, []);

  return (
    <section className={styles.section}>
      <h2>Log</h2>
      <pre className={styles.log} ref={pre} />
    </section>
  );
}
