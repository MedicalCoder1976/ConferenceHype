import { ImageResponse } from "next/og";

export const alt = "ConferenceHype: medical conference coverage in short video updates";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: "#12151f", color: "#ffffff" }}>
        <div style={{ display: "flex", fontSize: 104, fontWeight: 900 }}>
          <span>Conference</span>
          <span style={{ color: "#f4483a" }}>Hype</span>
        </div>
        <div style={{ marginTop: 28, fontSize: 48, lineHeight: 1.3 }}>Medical conference coverage in short, source-linked video updates</div>
        <div style={{ marginTop: 48, width: 220, height: 12, background: "#f4483a" }} />
      </div>
    ),
    size
  );
}
