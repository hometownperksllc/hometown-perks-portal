"use client";

import { useRef } from "react";
import { QRCodeCanvas } from "qrcode.react";

export default function QRCodeBlock({ url, development }: { url: string; development: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  function download() {
    if (!canvas.current) return;
    const link = document.createElement("a");
    link.href = canvas.current.toDataURL("image/png");
    link.download = development ? "connect-plate-development.png" : "connect-plate.png";
    link.click();
  }

  return (
    <div className="mt-4 space-y-2">
      {development && <p className="text-sm font-medium text-amber-200">Development QR code · for testing only</p>}
      <div className="w-fit rounded-xl bg-white">
        <QRCodeCanvas ref={canvas} value={url} size={1024} marginSize={4} title="Connect Plate QR code"
          style={{ width: 160, height: "auto", maxWidth: "100%" }} />
      </div>
      <button className="portal-button" type="button" onClick={download}>Download QR PNG</button>
    </div>
  );
}
