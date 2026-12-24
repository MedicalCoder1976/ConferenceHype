import { ImageResponse } from "next/og";

// 192px: Google wants a square icon in a multiple of 48.
export const size = { width: 192, height: 192 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#12151f", fontSize: 108, fontWeight: 900 }}>
        <span style={{ color: "#ffffff" }}>C</span>
        <span style={{ color: "#f4483a" }}>H</span>
      </div>
    ),
    size
  );
}
