import { describe, expect, it } from "vitest";
import { roadPhoto, roadVideo, stillAsset } from "./media";

describe("browser media sources", () => {
  it("maps only the bundled scene names to relative assets", () => {
    expect(stillAsset("dawn")).toBe("dawn.jpg");
    expect(stillAsset("highway")).toBe("highway.jpg");
    expect(stillAsset("mist")).toBe("mist.jpg");
    expect(stillAsset("delhi")).toBe("delhi.jpg");
    expect(stillAsset("unknown")).toBeUndefined();
    expect(stillAsset("constructor")).toBeUndefined();
  });

  it("preserves MP4 bytes and label when the OS omits the MIME type", async () => {
    const file = new File(["\0\0\0 ftypisom"], "road.mp4");
    const video = await roadVideo(file);
    expect(video.type).toBe("video/mp4");
    expect(video.name).toBe(file.name);
    expect(await video.arrayBuffer()).toEqual(await file.arrayBuffer());
  });

  it("recognizes the WebM container header", async () => {
    const file = new File(
      [new Uint8Array([26, 69, 223, 163, 1, 2, 3, 4])],
      "clip.webm",
    );
    expect((await roadVideo(file)).type).toBe("video/webm");
  });

  it("rejects renamed text before creating a media URL", async () => {
    const file = new File(["not a video"], "road.mp4", { type: "video/mp4" });
    await expect(roadVideo(file)).rejects.toThrow(/MP4 or WebM/);
  });

  it("validates JPEG and PNG magic bytes for uploaded photos", async () => {
    const jpg = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "a.jpg");
    expect((await roadPhoto(jpg)).type).toBe("image/jpeg");
    const png = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      "b.png",
    );
    expect((await roadPhoto(png)).type).toBe("image/png");
    const fake = new File(["<svg></svg>"], "fake.png", { type: "image/png" });
    await expect(roadPhoto(fake)).rejects.toThrow(/JPEG or PNG/);
  });
});
