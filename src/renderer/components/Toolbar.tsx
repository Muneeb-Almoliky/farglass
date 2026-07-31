import {
  BackIcon, BellIcon, HomeIcon, MenuIcon, MoonIcon, MutedIcon, PowerIcon,
  RecentsIcon, RotateIcon, StopIcon, SunIcon, VolumeDownIcon, VolumeUpIcon,
} from "./icons";
import styles from "./Toolbar.module.css";

interface ToolbarProps {
  live: boolean;
  muted: boolean;
  status: { name: string; res: string; fps: string; lag: string };
  onToggleSidebar(): void;
  onAction(act: string): void;
}

export function Toolbar({ live, muted, status, onToggleSidebar, onAction }: ToolbarProps) {
  const act = (name: string) => () => onAction(name);

  return (
    <footer className={styles.toolbar}>
      <button title="Toggle sidebar (Ctrl+B)" onClick={onToggleSidebar}><MenuIcon /></button>
      <div className={styles.group}>
        <button disabled={!live} title="Power button" onClick={act("power")}><PowerIcon /></button>
        <button disabled={!live} title="Volume down" onClick={act("voldown")}><VolumeDownIcon /></button>
        <button disabled={!live} title="Volume up" onClick={act("volup")}><VolumeUpIcon /></button>
      </div>
      <div className={`${styles.group} ${styles.nav}`}>
        <button disabled={!live} title="Back (or right-click)" onClick={act("back")}><BackIcon /></button>
        <button disabled={!live} title="Home (or middle-click)" onClick={act("home")}><HomeIcon /></button>
        <button disabled={!live} title="Recent apps" onClick={act("recents")}><RecentsIcon /></button>
      </div>
      <div className={styles.group}>
        <button disabled={!live} title={muted ? "Unmute device audio" : "Mute device audio"}
          onClick={act("mute")}>
          {muted ? <MutedIcon /> : <VolumeUpIcon />}
        </button>
        <button disabled={!live} title="Notification panel" onClick={act("notif")}><BellIcon /></button>
        <button disabled={!live} title="Rotate device" onClick={act("rotate")}><RotateIcon /></button>
        <button disabled={!live} title="Turn device screen off (keeps mirroring)"
          onClick={act("screenoff")}><MoonIcon /></button>
        <button disabled={!live} title="Turn device screen on" onClick={act("screenon")}><SunIcon /></button>
        <button disabled={!live} title="Disconnect" onClick={act("stop")}><StopIcon /></button>
      </div>
      <div className={styles.status}>
        <span className={styles.deviceName}>{status.name}</span>
        <span>{status.res}</span>
        <span>{status.fps}</span>
        <span title="Delay the device-to-laptop path has accumulated, and how far audio trails video">
          {status.lag}
        </span>
      </div>
    </footer>
  );
}
