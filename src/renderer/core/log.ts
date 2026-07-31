// App-wide log line sink. The log panel registers itself as the sink when it
// mounts; anything logged before that is buffered so startup lines aren't lost.

type Sink = (line: string) => void;

let sink: Sink | null = null;
const buffered: string[] = [];

export function log(line: string): void {
  const at = new Date().toTimeString().slice(0, 8);
  const stamped = `${at} ${line}`;
  if (sink) sink(stamped);
  else buffered.push(stamped);
}

export function setLogSink(next: Sink | null): void {
  sink = next;
  if (sink) for (const line of buffered.splice(0)) sink(line);
}
