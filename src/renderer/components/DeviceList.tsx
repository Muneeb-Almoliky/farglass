import type { Device } from "../../shared/ipc";
import shared from "../styles/shared.module.css";
import styles from "./DeviceList.module.css";

interface DeviceListProps {
  devices: Device[] | null;
  error: string | null;
  selected: string | null;
  live: string | null;
  onSelect(serial: string): void;
  onForget(serial: string): void;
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
          selected={device.serial === selected}
          mirroring={device.serial === live}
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
  onForget(serial: string): void;
}

function DeviceEntry({ device, selected, mirroring, onSelect, onForget }: DeviceEntryProps) {
  const usable = device.state === "device";
  const isNetwork = device.serial.includes(":"); // ip:port, as opposed to a USB hardware serial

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
        {isNetwork && (
          <button
            className={`${shared.mini} ${styles.forget}`}
            title="Forget this Wi-Fi device"
            onClick={(e) => {
              e.stopPropagation();
              onForget(device.serial);
            }}
          >
            ✕
          </button>
        )}
      </div>
      <div className={styles.detail}>
        <span className={`${styles.dot} ${dotState ?? ""}`} />
        {device.serial} · {mirroring ? "mirroring" : device.state}
      </div>
    </li>
  );
}
