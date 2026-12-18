type Port = {
  open(opts: { baudRate: number }): Promise<void>;
  readable: ReadableStream<Uint8Array>;
  close(): Promise<void>;
};
export function parseReading(line: string, now: number) {
  const { visibilityM, sensorAt } = JSON.parse(line);
  if (
    typeof visibilityM !== "number" ||
    !Number.isFinite(visibilityM) ||
    visibilityM < 0 ||
    visibilityM > 100000 ||
    !Number.isSafeInteger(sensorAt) ||
    sensorAt > now ||
    now - sensorAt >= 2000
  )
    throw Error(
      "Expected fresh visibilityM and sensorAt in Unix milliseconds.",
    );
  return { visibilityM, sensorAt };
}

function snapshot(video: HTMLVideoElement) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(
    1,
    1280 / Math.max(video.videoWidth, video.videoHeight),
  );
  canvas.width = video.videoWidth * scale;
  canvas.height = video.videoHeight * scale;
  if (!canvas.width || !canvas.height || video.readyState < 2)
    throw Error("Camera frame unavailable.");
  const cameraAt = Date.now();
  canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
  return { cameraAt, url: canvas.toDataURL("image/jpeg", 0.9) };
}

async function withCamera<T>(
  signal: AbortSignal,
  read: (video: HTMLVideoElement) => Promise<T>,
) {
  signal.throwIfAborted();
  const media = await navigator.mediaDevices.getUserMedia({
    video: true,
    audio: false,
  });
  const video = document.createElement("video");
  video.muted = true;
  video.srcObject = media;
  const stop = () => media.getTracks().forEach((t) => t.stop());
  signal.addEventListener("abort", stop);
  try {
    signal.throwIfAborted();
    await video.play();
    signal.throwIfAborted();
    return await read(video);
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
}
export const cameraPhoto = (signal: AbortSignal) =>
  withCamera(signal, async (video) => snapshot(video));

export async function capture(signal: AbortSignal) {
  const serial = (
    navigator as Navigator & { serial?: { requestPort(): Promise<Port> } }
  ).serial;
  if (!serial || !navigator.mediaDevices)
    throw Error(
      "Use desktop Chrome or Edge on localhost with a camera and serial port.",
    );
  const port = await serial.requestPort();
  return withCamera(signal, async (video) => {
    await port.open({ baudRate: 9600 });
    try {
      const reader = port.readable.getReader();
      const cancel = () => {
        void reader.cancel().catch(() => {});
      };
      const timer = setTimeout(cancel, 10000);
      signal.addEventListener("abort", cancel);
      try {
        const decoder = new TextDecoder();
        let buffer = "";
        // The port may open mid-message: discard text before the first newline.
        let synced = false;
        while (true) {
          signal.throwIfAborted();
          const chunk = await reader.read();
          if (chunk.done)
            throw Error("No complete sensor report within 10 seconds.");
          buffer += decoder.decode(chunk.value, { stream: true });
          if (buffer.length > 4096) throw Error("Sensor message too long.");
          let reading;
          while (!reading && buffer.includes("\n")) {
            const end = buffer.indexOf("\n");
            const line = buffer.slice(0, end).trim();
            buffer = buffer.slice(end + 1);
            if (!synced) {
              synced = true;
              continue;
            }
            try {
              if (line) reading = parseReading(line, Date.now());
            } catch {
              // Skip malformed or stale lines until a fresh reading arrives.
            }
          }
          if (!reading) continue;
          return {
            ...reading,
            ...snapshot(video),
          };
        }
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        reader.releaseLock();
      }
    } finally {
      await port.close();
    }
  });
}
