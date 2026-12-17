import { useState } from "react";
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
  function photo(file?: File) {
    image("");
    setMsg("");
    if (!file) return;
    if (
      file.size > 4400000 ||
      !["image/jpeg", "image/png"].includes(file.type)
    ) {
      setMsg("Choose a JPEG or PNG below 4.4 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => image(String(reader.result));
    reader.onerror = () => setMsg("Unable to read image");
    reader.readAsDataURL(file);
  }
  const field = (i: number, v: Partial<Vehicle>) =>
    update(list.map((row, k) => (k === i ? { ...row, ...v } : row)));
  return (
    <form
      className="options inspect"
      onSubmit={(e) => {
        e.preventDefault();
        if (
          z.endM <= z.startM ||
          new Set(list.map((x) => x.id)).size !== list.length
        ) {
          setMsg("Check zone bounds and duplicate vehicle IDs.");
          return;
        }
        const id = crypto.randomUUID().replaceAll("-", "");
        start(
          {
            source: "inspection",
            monitor: list[monitor].id,
            requestId: id,
            zone: z,
            observation: {
              image: url.split(",")[1],
              visibilityM: Number(meters),
              sourceId: id,
              vehicles: list.map(({ id, m, direction, speedMps }) => ({
                id,
                m,
                direction,
                speedMps,
                segment: z.id,
              })),
            },
          },
          url,
        );
      }}
    >
      <p>
        Test a photo against your own visibility reading and fleet. Positions
        advance from the values you enter. This is a local, untimed inspection.
      </p>
      <label className="file">
        {url ? <img alt="Selected road" src={url} /> : <FileImage />}Road photo
        <input
          aria-label="Road photo"
          type="file"
          accept="image/png,image/jpeg"
          required
          onChange={(e) => photo(e.target.files?.[0])}
        />
      </label>
      <div className="fields">
        <label>
          Visibility (m)
          <input
            type="number"
            min={0}
            max={100000}
            placeholder="Reading"
            required
            value={meters}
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
      <h3>Vehicle positions</h3>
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
              choose(0);
              update(list.filter((_, k) => k !== i));
            }}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      {msg && <p role="alert">{msg}</p>}
      <div className="formend">
        <button
          type="button"
          disabled={list.length >= 500}
          onClick={() => update([...list, { ...list[0], id: "", m: 0 }])}
        >
          <Plus />
          Add vehicle
        </button>
        <button className="apply" disabled={!url || busy}>
          <ScanLine />
          Analyze photo
        </button>
      </div>
    </form>
  );
}
