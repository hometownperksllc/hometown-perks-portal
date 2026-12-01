"use client";

import { useEffect, useRef } from "react";

export default function LocalAdPreview({ file }: { file: File }) {
  const link = useRef<HTMLAnchorElement>(null);
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    link.current?.setAttribute("href", url);
    image.current?.setAttribute("src", url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <div className="min-w-0 break-all">
      {/* The preview uses an object URL for a local file. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {file.type.startsWith("image/") && <img ref={image} alt="" className="mb-2 size-16 rounded object-contain" />}
      <a ref={link} target="_blank" rel="noopener noreferrer" className="underline">{file.name}</a>
    </div>
  );
}
