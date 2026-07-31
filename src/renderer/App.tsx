import { useCallback, useEffect, useRef, useState } from "react";
import type { Device } from "../shared/ipc";
import { AudioPlayer } from "./core/audio";
import { ScreenRenderer } from "./core/decoder";
import { attachInput } from "./core/input";
import { log } from "./core/log";
import * as msg from "./core/protocol";
import { PairModal } from "./components/PairModal";
import { Sidebar } from "./components/Sidebar";
import { Stage } from "./components/Stage";
import { Toolbar } from "./components/Toolbar";
import styles from "./App.module.css";

const bridge = window.bridge;
const DEVICE_POLL_MS = 4000;
// Breathing room between the video and the edges of the stage, in px.
const STAGE_PADDING = 20;

export interface Quality {
  maxSize: number;
  bitRate: number;
  maxFps: number;
}

export function App() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [live, setLive] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [muted, setMuted] = useState(false);
  const [pairOpen, setPairOpen] = useState(false);
  const [quality, setQuality] = useState<Quality>({
    maxSize: 1080,
    bitRate: 8_000_000,
    maxFps: 60,
  });
  const [statusName, setStatusName] = useState("—");
  const [statusRes, setStatusRes] = useState("");
  const [statusFps, setStatusFps] = useState("");
  const [statusLag, setStatusLag] = useState("");
  const [sidebarHidden, setSidebarHidden] = useState(
    () => Boolean(localStorage.getItem("sidebar-hidden")),
  );

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<ScreenRenderer | null>(null);
  const audioRef = useRef<AudioPlayer | null>(null);
  if (!audioRef.current) audioRef.current = new AudioPlayer();
  const audio = audioRef.current;

  // The streaming core is wired up once and outlives any single render, so the
  // input layer and the fps timer read the live serial through a ref.
  const liveRef = useRef<string | null>(null);
  const startPending = useRef(false);
  const lastStarves = useRef(0);

  // Scale the canvas (up or down) to fill the stage while keeping the video's
  // aspect ratio. The element's bounds always match the video exactly, which
  // keeps the mouse-to-touch coordinate mapping trivial.
  const fitCanvas = useCallback(() => {
    const renderer = rendererRef.current;
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!renderer || !canvas || !stage || !renderer.width) return;
    const scale = Math.min(
      (stage.clientWidth - STAGE_PADDING) / renderer.width,
      (stage.clientHeight - STAGE_PADDING) / renderer.height,
    );
    canvas.style.width = `${Math.floor(renderer.width * scale)}px`;
    canvas.style.height = `${Math.floor(renderer.height * scale)}px`;
  }, []);

  const onStopped = useCallback(() => {
    liveRef.current = null;
    setLive(null);
    setStreaming(false);
    rendererRef.current?.reset();
    audio.stop();
    setStatusName("—");
    setStatusRes("");
    setStatusFps("");
    setStatusLag("");
    lastStarves.current = 0;
  }, [audio]);

  const stopSession = useCallback(async () => {
    if (!liveRef.current) return;
    await bridge.stopSession();
    onStopped();
  }, [onStopped]);

  const startSession = useCallback(async (serial: string) => {
    if (startPending.current) return;
    startPending.current = true;
    try {
      await stopSession();
      log(`starting session on ${serial}…`);
      const res = await bridge.startSession(serial, quality);
      if (!res.ok) {
        log(`failed to start: ${res.error}`);
        // A start can fail after frames have already arrived; clear them so a
        // dead session doesn't look live.
        onStopped();
        return;
      }
      liveRef.current = serial;
      setLive(serial);
      audio.start();
    } finally {
      startPending.current = false;
    }
  }, [stopSession, onStopped, audio, quality]);

  const refreshDevices = useCallback(async () => {
    const res = await bridge.listDevices();
    if (res.ok) {
      setDevices(res.devices);
      setDeviceError(null);
    } else {
      setDevices([]);
      setDeviceError(res.error);
    }
  }, []);

  useEffect(() => {
    refreshDevices();
    const timer = setInterval(refreshDevices, DEVICE_POLL_MS);
    return () => clearInterval(timer);
  }, [refreshDevices]);

  // Wiring for the streaming core. Everything here detaches on cleanup, so a
  // remount (StrictMode in dev, or fast refresh) can't double-subscribe.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const stage = stageRef.current!;
    const renderer = new ScreenRenderer(canvas, {
      onResize: ({ width, height }) => {
        setStatusRes(`${width}×${height}`);
        fitCanvas();
      },
      // The canvas stays hidden until a frame has been painted, so it is
      // never shown at raw video size or holding a stale image.
      onFirstFrame: () => {
        fitCanvas();
        setStreaming(true);
        canvas.focus();
      },
    });
    rendererRef.current = renderer;

    const observer = new ResizeObserver(fitCanvas);
    observer.observe(stage);

    const detachInput = attachInput(canvas, {
      active: () => liveRef.current !== null,
      frame: () => renderer,
      send: (buffer) => bridge.sendControl(buffer),
      readClipboard: () => bridge.readClipboard(),
    });

    const unsubscribe = [
      bridge.onVideoPacket((packet) => renderer.push(packet)),
      bridge.onAudioPacket((data) => audio.push(data)),
      bridge.onLog(log),
      bridge.onSessionEvent((ev) => {
        switch (ev.type) {
          case "device-name":
            setStatusName(ev.name);
            break;
          case "video-meta":
            renderer.setSize(ev.width, ev.height);
            log(`video stream: ${ev.codec} ${ev.width}×${ev.height}`);
            break;
          case "error":
            log(`session error: ${ev.error}`);
            onStopped();
            break;
          case "stopped":
            if (liveRef.current) onStopped();
            break;
        }
      }),
    ];

    const fpsTimer = setInterval(() => {
      if (!liveRef.current) return;
      setStatusFps(`${renderer.takeFrameCount()} fps`);

      // Where the delay is. `net` is how far the device-to-laptop path has
      // fallen behind since the session started: flat is healthy, climbing
      // means the link can't carry the current bitrate. `a/v` is how far
      // audio trails video.
      const video = renderer.stats();
      const { backlog, starves } = audio.stats();
      setStatusLag(
        `net ${video.arrivalLagMs >= 0 ? "+" : ""}${Math.round(video.arrivalLagMs)}ms · ` +
        `a/v ${Math.round(backlog * 1000)}ms`,
      );
      if (starves > lastStarves.current) {
        log(`audio ran dry ${starves - lastStarves.current}× (buffer now ${Math.round(audio.stats().target * 1000)}ms). The link is behind.`);
        lastStarves.current = starves;
      }
    }, 1000);

    return () => {
      for (const off of unsubscribe) off();
      detachInput();
      observer.disconnect();
      clearInterval(fpsTimer);
      renderer.close();
      if (rendererRef.current === renderer) rendererRef.current = null;
    };
  }, [fitCanvas, onStopped, audio]);

  const toggleSidebar = useCallback(() => {
    setSidebarHidden((hidden) => {
      const next = !hidden;
      localStorage.setItem("sidebar-hidden", next ? "1" : "");
      return next;
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar]);

  const tap = (key: number) => {
    bridge.sendControl(msg.keycode(msg.KeyAction.DOWN, key));
    bridge.sendControl(msg.keycode(msg.KeyAction.UP, key));
  };

  const actions: Record<string, () => void> = {
    power: () => tap(msg.AKey.POWER),
    volup: () => tap(msg.AKey.VOLUME_UP),
    voldown: () => tap(msg.AKey.VOLUME_DOWN),
    back: () => tap(msg.AKey.BACK),
    home: () => tap(msg.AKey.HOME),
    recents: () => tap(msg.AKey.APP_SWITCH),
    notif: () => bridge.sendControl(msg.simple(msg.Type.EXPAND_NOTIFICATION_PANEL)),
    rotate: () => bridge.sendControl(msg.simple(msg.Type.ROTATE_DEVICE)),
    screenoff: () => bridge.sendControl(msg.setDisplayPower(false)),
    screenon: () => bridge.sendControl(msg.setDisplayPower(true)),
    mute: () => {
      audio.setMuted(!audio.muted);
      setMuted(audio.muted);
    },
    stop: () => void stopSession(),
  };

  const onToolbarAction = (act: string) => {
    if (!liveRef.current) return;
    actions[act]?.();
    canvasRef.current?.focus();
  };

  const enableWifi = async () => {
    const serial = selected ?? live;
    if (!serial) {
      log("select a USB device first");
      return;
    }
    log(`switching ${serial} to Wi-Fi…`);
    const res = await bridge.connectWifi(serial);
    log(res.ok ? `connected over Wi-Fi: ${res.address}` : `Wi-Fi failed: ${res.error}`);
    refreshDevices();
  };

  const connectManual = async (addr: string) => {
    const res = await bridge.connectManual(addr);
    log(res.ok ? res.message : `connect failed: ${res.error}`);
    refreshDevices();
  };

  const forgetDevice = async (serial: string) => {
    log(`disconnecting ${serial}…`);
    const res = await bridge.disconnectDevice(serial);
    log(res.ok ? `disconnected ${serial}` : `disconnect failed: ${res.error}`);
    refreshDevices();
  };

  const closePair = useCallback(() => setPairOpen(false), []);

  return (
    <div className={styles.app}>
      <Sidebar
        devices={devices}
        deviceError={deviceError}
        selected={selected}
        live={live}
        hidden={sidebarHidden}
        quality={quality}
        onQualityChange={setQuality}
        onRefresh={refreshDevices}
        onSelect={(serial) => {
          setSelected(serial);
          void startSession(serial);
        }}
        onForget={forgetDevice}
        onEnableWifi={enableWifi}
        onConnectManual={connectManual}
        onOpenPair={() => setPairOpen(true)}
      />
      <main className={styles.main}>
        <Stage stageRef={stageRef} canvasRef={canvasRef} streaming={streaming} />
        <Toolbar
          live={live !== null}
          muted={muted}
          status={{ name: statusName, res: statusRes, fps: statusFps, lag: statusLag }}
          onToggleSidebar={toggleSidebar}
          onAction={onToolbarAction}
        />
      </main>
      {pairOpen && <PairModal onClose={closePair} onConnected={refreshDevices} />}
    </div>
  );
}
