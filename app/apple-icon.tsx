import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#12151f", fontSize: 100, fontWeight: 900 }}>
        <span style={{ color: "#ffffff" }}>C</span>
        <span style={{ color: "#f4483a" }}>H</span>
      </div>
    ),
    size
  );
}
