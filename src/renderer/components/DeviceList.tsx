import { isNetworkSerial, type Device } from "../../shared/ipc";
import shared from "../styles/shared.module.css";
import styles from "./DeviceList.module.css";

interface DeviceListProps {
  devices: Device[] | null;
  error: string | null;
  selected: string | null;
  live: string | null;
  onSelect(serial: string): void;
  onForget(serials: string[]): void;
}

export function DeviceList({ devices, error, selected, live, onSelect, onForget }: DeviceListProps) {
  const message = (text: string) => (
    <ul className={styles.list}><li className={styles.empty}>{text}</li></ul>
  );

  if (devices === null) return message("Scanning…");
  if (error) return message(error);
  if (devices.length === 0) return message("No devices found");

  return (
    <ul className={styles.list}>
      {devices.map((device) => (
        <DeviceEntry
          key={device.serial}
          device={device}
          selected={selected !== null && device.serials.includes(selected)}
          mirroring={live !== null && device.serials.includes(live)}
          onSelect={onSelect}
          onForget={onForget}
        />
      ))}
    </ul>
  );
}

interface DeviceEntryProps {
  device: Device;
  selected: boolean;
  mirroring: boolean;
  onSelect(serial: string): void;
  onForget(serials: string[]): void;
}

function DeviceEntry({ device, selected, mirroring, onSelect, onForget }: DeviceEntryProps) {
  const usable = device.state === "device";
  const network = device.serials.filter(isNetworkSerial);
  const overUsb = device.serials.some((s) => !isNetworkSerial(s));

  // How the phone is reachable. Also explains the ✕, which only appears when
  // there is a network transport to disconnect.
  const link = overUsb && network.length > 0 ? "USB + Wi-Fi" : overUsb ? "USB" : "Wi-Fi";

  const title = !usable
    ? (device.state === "unauthorized" ? "Accept the USB debugging prompt on the phone" : undefined)
    : mirroring ? "Click to reconnect" : "Click to start mirroring";

  // adb reports several device states; anything without its own colour falls
  // back to the neutral dot.
  const dotState = mirroring ? styles.live : styles[device.state];

  return (
    <li
      className={usable ? (selected ? styles.selected : undefined) : styles.unusable}
      title={title}
      onClick={usable ? () => onSelect(device.serial) : undefined}
    >
      <div className={styles.nameRow}>
        <span className={styles.name}>{device.model || device.serial}</span>
        {network.length > 0 && (
          <button
            className={`${shared.mini} ${styles.forget}`}
            title={`Forget ${network.join(", ")}`}
            onClick={(e) => {
              e.stopPropagation();
              onForget(network);
            }}
          >
            ✕
          </button>
        )}
      </div>
      <div className={styles.detail} title={device.serials.join("\n")}>
        <span className={`${styles.dot} ${dotState ?? ""}`} />
        {link} · {mirroring ? "mirroring" : device.state}
      </div>
    </li>
  );
}
