import { capture, cameraPhoto } from "./sensor";
import { roadPhoto } from "./media";
import { reports, type Report } from "./client";
import { useRef, useEffect, useState } from "react";
import { FileImage, Plus, Trash2, ScanLine } from "lucide-react";
import type { Vehicle, Input, Zone } from "./client";

export function Inspect({
  vehicles,
  zone,
  start,
  busy,
}: {
  vehicles: Vehicle[];
  zone: Zone;
  start: (i: Input, url: string) => void;
  busy: boolean;
}) {
  const [list, update] = useState(vehicles),
    [z, setZone] = useState(zone),
    [monitor, choose] = useState(0);
  const [url, image] = useState(""),
    [msg, setMsg] = useState(""),
    [meters, sensor] = useState("");
  const [mode, modeSet] = useState("manual");
  const [rows, setRows] = useState<Report[]>([]);
  const [selected, pick] = useState(0);
  const [waiting, wait] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const station = mode === "station" ? rows[selected] : undefined;
  const device = mode === "device";
  async function load() {
    wait(true);
    setMsg("");
    setRows([]);
    pick(0);
    try {
      setRows(await reports());
    } catch (e) {
      setMsg(String(e));
    } finally {
      wait(false);
    }
  }
  const fileInput = useRef<HTMLInputElement>(null);
  async function takePhoto() {
    const task = new AbortController();
    controller.current = task;
    wait(true);
    setMsg("");
    image("");
    if (fileInput.current) fileInput.current.value = "";
    try {
      image((await cameraPhoto(task.signal)).url);
    } catch (e) {
      setMsg(String(e));
    } finally {
      wait(false);
    }
  }
  function photo(file?: File) {
    image("");
    setMsg("");
    if (!file) return;
    wait(true);
    void roadPhoto(file)
      .then((normalized) => {
        const reader = new FileReader();
        reader.onloadend = () => wait(false);
        reader.onload = () => image(String(reader.result));
        reader.onerror = () => setMsg("Unable to read image");
        reader.readAsDataURL(normalized);
      })
      .catch((e) => {
        wait(false);
        setMsg(String(e));
      });
  }
  const field = (i: number, v: Partial<Vehicle>) =>
    update(list.map((row, k) => (k === i ? { ...row, ...v } : row)));
  return (
    <form
      className="options inspect"
      onSubmit={async (e) => {
        e.preventDefault();
        if (waiting || busy || monitor < 0) return;
        if (
          z.endM <= z.startM ||
          new Set(list.map((x) => x.id)).size !== list.length
        ) {
          setMsg("Check zone bounds and duplicate vehicle IDs.");
          return;
        }
        let reading;
        if (device) {
          const task = new AbortController();
          controller.current = task;
          wait(true);
          setMsg("");
          try {
            reading = await capture(task.signal);
            task.signal.throwIfAborted();
          } catch (e) {
            setMsg(String(e));
            return;
          } finally {
            wait(false);
          }
        }
        const frame = reading?.url ?? url;
        const id = crypto.randomUUID().replaceAll("-", "");
        start(
          {
            source: device ? "stream" : "inspection",
            stationAt: station?.observedAt,
            monitor: list[monitor].id,
            requestId: id,
            zone: z,
            observation: {
              cameraAt: reading?.cameraAt,
              sensorAt: reading?.sensorAt,
              image: frame.split(",")[1],
              visibilityM:
                reading?.visibilityM ?? station?.visibilityM ?? Number(meters),
              sourceId: id,
              vehicles: list.map(({ id, m, direction, speedMps }) => ({
                id,
                m,
                direction,
                speedMps,
                segment: z.id,
                observedAt: device ? Date.now() : undefined,
              })),
            },
          },
          frame,
        );
      }}
    >
      <label>
        Visibility source
        <select
          value={mode}
          disabled={waiting || busy}
          onChange={(e) => {
            const next = e.target.value;
            modeSet(next);
            setMsg("");
            sensor("");
            if (next === "station") void load();
          }}
        >
          <option value="manual">Manual simulation</option>
          <option value="station">Delhi airport · observed reports</option>
          <option value="device">Camera + USB visibility sensor</option>
        </select>
      </label>
      {mode === "station" && (
        <div className="report">
          <p>
            NOAA · VIDP · last six hours. Pair an airport observation with a
            separate photo for a simulation only. This cannot verify NH-44
            conditions.
          </p>
          {station && (
            <>
              <label>
                Report time (local)
                <select
                  value={selected}
                  onChange={(e) => pick(Number(e.target.value))}
                >
                  {rows.map((r, i) => (
                    <option key={r.observedAt} value={i}>
                      {new Date(r.observedAt).toLocaleString()} ·{" "}
                      {r.visibilityM} m
                    </option>
                  ))}
                </select>
              </label>
              <code>{station.raw}</code>
            </>
          )}
          {!station && msg && <p role="alert">{msg}</p>}
          {!station && (
            <button type="button" disabled={waiting} onClick={load}>
              {waiting ? "Loading reports…" : "Retry"}
            </button>
          )}
        </div>
      )}
      {device ? (
        <div className="report">
          <p>
            One capture on this laptop. Point the camera at the same road
            segment as the sensor. Connect a 9600 baud adapter sending one JSON
            line per measurement with visibilityM and sensorAt (Unix ms). Your
            camera and sensor are released after capture.
          </p>
          <p>
            Vehicle positions are simulated. The browser cannot verify device
            identity or location.
          </p>
        </div>
      ) : (
        <>
          <label className="file">
            {url ? <img alt="Selected road" src={url} /> : <FileImage />}Road
            photo
            <input
              ref={fileInput}
              disabled={waiting || busy}
              aria-label="Road photo"
              type="file"
              accept="image/png,image/jpeg"
              required={!url}
              onChange={(e) => photo(e.target.files?.[0])}
            />
          </label>
          <button
            type="button"
            disabled={waiting || busy}
            onClick={takePhoto}
            style={{ marginBottom: 16 }}
          >
            Take camera snapshot
          </button>
        </>
      )}
      <div className="fields">
        <label>
          Visibility (m)
          <input
            type="number"
            min={0}
            max={100000}
            placeholder={device ? "On capture" : "Reading"}
            required
            readOnly={mode !== "manual"}
            step="any"
            value={device ? "" : (station?.visibilityM ?? meters)}
            onChange={(e) => sensor(e.target.value)}
          />
        </label>
        {(["startM", "endM"] as const).map((k) => (
          <label key={k}>
            {k === "startM" ? "Zone start" : "Zone end"} (m)
            <input
              required
              type="number"
              min={0}
              max={1000000}
              value={z[k]}
              onChange={(e) => setZone({ ...z, [k]: Number(e.target.value) })}
            />
          </label>
        ))}
        <label>
          Carriageway
          <select
            value={z.direction}
            onChange={(e) =>
              setZone({ ...z, direction: e.target.value as "N" | "S" })
            }
          >
            <option value="N">North</option>
            <option value="S">South</option>
          </select>
        </label>
      </div>
      <h3>Simulated vehicle positions</h3>
      <p>
        Metres increase northward. Only the selected cab can play audio on this
        device.
      </p>
      <div className="editrow">
        <span>Listen</span>
        <span>ID</span>
        <span>Direction</span>
        <span>At (m)</span>
        <span>m/s</span>
      </div>
      {list.map((v, i) => (
        <div className="editrow" key={i}>
          <input
            type="radio"
            required
            name="cab"
            aria-label={"Listen to " + v.id}
            checked={monitor === i}
            onChange={() => choose(i)}
          />
          <input
            aria-label="Vehicle ID"
            pattern="[a-zA-Z0-9_\-]+"
            maxLength={32}
            required
            value={v.id}
            onChange={(e) => field(i, { id: e.target.value })}
          />
          <select
            aria-label="Direction"
            value={v.direction}
            onChange={(e) =>
              field(i, { direction: e.target.value as "N" | "S" })
            }
          >
            <option value="N">North</option>
            <option value="S">South</option>
          </select>
          {(["m", "speedMps"] as const).map((k) => (
            <input
              aria-label={k}
              key={k}
              type="number"
              step="any"
              required
              min={0}
              max={k === "m" ? 1000000 : 80}
              value={v[k]}
              onChange={(e) => field(i, { [k]: Number(e.target.value) })}
            />
          ))}
          <button
            type="button"
            disabled={list.length === 1}
            aria-label="Remove vehicle"
            onClick={() => {
              choose(monitor === i ? -1 : monitor > i ? monitor - 1 : monitor);
              update(list.filter((_, k) => k !== i));
            }}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      {msg && (mode !== "station" || station) && <p role="alert">{msg}</p>}
      <div className="formend">
        <button
          type="button"
          disabled={list.length >= 500}
          onClick={() => update([...list, { ...list[0], id: "", m: 0 }])}
        >
          <Plus />
          Add vehicle
        </button>
        <button
          className="apply"
          disabled={
            waiting ||
            busy ||
            (!device && !url) ||
            (mode === "station" && !station)
          }
        >
          <ScanLine />
          {waiting
            ? "Waiting…"
            : device
              ? "Capture and evaluate"
              : station
                ? "Run simulation"
                : "Analyze photo"}
        </button>
      </div>
    </form>
  );
}
