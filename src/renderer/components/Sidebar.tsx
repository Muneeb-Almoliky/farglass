import { useState } from "react";
import type { Device } from "../../shared/ipc";
import type { Quality } from "../App";
import shared from "../styles/shared.module.css";
import { DeviceList } from "./DeviceList";
import { LogPanel } from "./LogPanel";
import { ArrowRightIcon, RefreshIcon } from "./icons";
import styles from "./Sidebar.module.css";

interface SidebarProps {
  devices: Device[] | null;
  deviceError: string | null;
  selected: string | null;
  live: string | null;
  hidden: boolean;
  quality: Quality;
  onQualityChange(quality: Quality): void;
  onRefresh(): void;
  onSelect(serial: string): void;
  onForget(serials: string[]): void;
  onEnableWifi(): void;
  onConnectManual(addr: string): void;
  onOpenPair(): void;
}

export function Sidebar(props: SidebarProps) {
  const [wifiAddr, setWifiAddr] = useState("");

  const connect = () => {
    const addr = wifiAddr.trim();
    if (addr) props.onConnectManual(addr);
  };

  const setQuality = (patch: Partial<Quality>) =>
    props.onQualityChange({ ...props.quality, ...patch });

  return (
    <aside className={props.hidden ? `${styles.sidebar} ${styles.hidden}` : styles.sidebar}>
      <section>
        <div className={styles.sectionHead}>
          <h2>Devices</h2>
          <button className={shared.mini} title="Refresh device list" onClick={props.onRefresh}>
            <RefreshIcon size={13} />
          </button>
        </div>
        <DeviceList
          devices={props.devices}
          error={props.deviceError}
          selected={props.selected}
          live={props.live}
          onSelect={props.onSelect}
          onForget={props.onForget}
        />
      </section>

      <section>
        <h2>Wi-Fi</h2>
        <button className={shared.wide} title="Switch the selected USB device to Wi-Fi"
          onClick={props.onEnableWifi}>
          Enable Wi-Fi for selected device
        </button>
        <button className={shared.wide} title="Pair a device with QR code or pairing code"
          onClick={props.onOpenPair}>
          Pair wirelessly…
        </button>
        <div className={shared.row}>
          <input
            type="text"
            placeholder="192.168.1.20:5555"
            spellCheck={false}
            value={wifiAddr}
            onChange={(e) => setWifiAddr(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && connect()}
          />
          <button className={shared.mini} title="adb connect" onClick={connect}>
            <ArrowRightIcon size={13} />
          </button>
        </div>
      </section>

      <section>
        <h2>Quality</h2>
        <div className={shared.row}>
          <label>
            Max size
            <select
              value={props.quality.maxSize}
              onChange={(e) => setQuality({ maxSize: Number(e.target.value) })}
            >
              <option value={720}>720</option>
              <option value={1080}>1080</option>
              <option value={1440}>1440</option>
              <option value={0}>Native</option>
            </select>
          </label>
          <label>
            Bit rate
            <select
              value={props.quality.bitRate}
              onChange={(e) => setQuality({ bitRate: Number(e.target.value) })}
            >
              <option value={4_000_000}>4 Mbps</option>
              <option value={8_000_000}>8 Mbps</option>
              <option value={16_000_000}>16 Mbps</option>
            </select>
          </label>
        </div>
        <div className={shared.row}>
          <label>
            Frame rate
            <select
              value={props.quality.maxFps}
              onChange={(e) => setQuality({ maxFps: Number(e.target.value) })}
            >
              <option value={30}>30 fps</option>
              <option value={60}>60 fps</option>
              <option value={120}>120 fps</option>
            </select>
          </label>
        </div>
        <p className={`${shared.hint} ${styles.note}`}>
          Changes apply the next time you start a session.
        </p>
      </section>

      <LogPanel />
    </aside>
  );
}
