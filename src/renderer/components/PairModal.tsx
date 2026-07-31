import { useEffect, useState } from "react";
import { log } from "../core/log";
import shared from "../styles/shared.module.css";
import styles from "./PairModal.module.css";

const bridge = window.bridge;

// Identifies one QR pairing run. The main process ignores a cancel whose id is
// no longer the current run, so a close/reopen in quick succession can't have
// its cancel land on the run that replaced it.
let pairRunId = 0;

interface PairModalProps {
  onClose(): void;
  onConnected(): void;
}

// Mounted only while the dialog is open. Both effects detach on unmount, so
// closing the dialog really does stop the pairing run behind it.
export function PairModal({ onClose, onConnected }: PairModalProps) {
  const [qr, setQr] = useState<string | null>(null);
  const [status, setStatus] = useState("Waiting for a phone to scan…");
  const [host, setHost] = useState("");
  const [code, setCode] = useState("");
  const [manualStatus, setManualStatus] = useState("");

  useEffect(() => {
    return bridge.onPairEvent((ev) => {
      switch (ev.type) {
        case "found":
          setStatus(`Phone found at ${ev.address}, pairing…`);
          break;
        case "paired":
          setStatus("Paired. Connecting…");
          break;
        case "connected":
          setStatus(`Connected: ${ev.address}`);
          log(`paired and connected to ${ev.address}`);
          onConnected();
          setTimeout(onClose, 1200);
          break;
        case "paired-only":
          setStatus(
            "Paired, but the device didn't advertise a connect port. Enter the IP and port from the Wireless debugging screen in the sidebar.",
          );
          break;
        case "attempt-failed":
          setStatus(`${ev.address} didn't answer. Still scanning…`);
          log(`pairing attempt at ${ev.address} failed: ${ev.error}`);
          break;
        case "log":
          log(ev.message);
          break;
        case "error":
          setStatus(`Pairing failed: ${ev.error}`);
          break;
        case "timeout":
          setStatus("Timed out. Reopen this dialog to try again.");
          break;
      }
    });
  }, [onClose, onConnected]);

  useEffect(() => {
    const id = String(++pairRunId);
    let cancelled = false;
    bridge.pairQrStart(id).then((res) => {
      if (cancelled) return;
      if (res.ok) setQr(res.qr);
      else setStatus(res.error);
    });
    return () => {
      cancelled = true;
      bridge.pairQrCancel(id);
    };
  }, []);

  const pairManual = async () => {
    const h = host.trim();
    const c = code.trim();
    if (!h || !c) {
      setManualStatus("Enter both the address and the pairing code.");
      return;
    }
    setManualStatus("Pairing…");
    const res = await bridge.pairManual(h, c);
    if (!res.ok) {
      setManualStatus(`Failed: ${res.error}`);
      return;
    }
    onConnected();
    if (res.connected) {
      setManualStatus(`Connected: ${res.connected}`);
      setTimeout(onClose, 1200);
    } else {
      setManualStatus(
        "Paired. Now connect with the IP and port from the Wireless debugging screen, using the sidebar field.",
      );
    }
  };

  return (
    <div
      className={styles.backdrop}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className={styles.modal}>
        <div className={styles.head}>
          <h2>Pair wirelessly</h2>
          <button className={shared.mini} title="Close" onClick={onClose}>✕</button>
        </div>
        <p className={shared.hint}>
          On the phone: Settings → Developer options → <b>Wireless debugging</b> (same Wi-Fi network).
        </p>
        <p className={shared.hint}>
          A VPN on this laptop usually blocks local connections. Disconnect it, or enable its
          LAN access option, before pairing.
        </p>
        <div className={styles.cols}>
          <div className={styles.col}>
            <h3>Scan QR code</h3>
            <p className={shared.hint}>Tap “Pair device with QR code” and scan:</p>
            <img className={styles.qr} alt="pairing QR code" src={qr ?? undefined} />
            <p className={`${shared.hint} ${styles.status}`}>{status}</p>
          </div>
          <div className={styles.col}>
            <h3>Or use a pairing code</h3>
            <p className={shared.hint}>Tap “Pair device with pairing code”, then enter what the phone shows:</p>
            <input
              type="text"
              placeholder="IP address & port, e.g. 192.168.1.20:37123"
              spellCheck={false}
              value={host}
              onChange={(e) => setHost(e.target.value)}
            />
            <input
              type="text"
              placeholder="6-digit pairing code"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <button className={shared.wide} onClick={pairManual}>Pair</button>
            <p className={`${shared.hint} ${styles.status}`}>{manualStatus}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
