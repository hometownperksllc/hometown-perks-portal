"use client";

import { useState } from "react";
import type { SignedAdAsset } from "@/lib/ad-files";

export function AdAsset({ asset, label }: { asset: SignedAdAsset; label?: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = asset.kind === "image" && failedUrl !== asset.url;

  return (
    <figure className="w-full min-w-0 max-w-52 overflow-hidden rounded-xl border border-slate-700 bg-slate-950">
      <a
        href={asset.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`View ${asset.name} (opens in a new tab)`}
        className="flex h-24 items-center justify-center border-b border-slate-800 bg-slate-900 p-2 hover:bg-slate-800 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-400 sm:h-28"
      >
        {showImage ? (
          // eslint-disable-next-line @next/next/no-img-element -- Keep private signed URLs out of the image optimizer cache.
          <img src={asset.url} alt="" loading="lazy" className="h-full w-full object-contain" onError={() => setFailedUrl(asset.url)} />
        ) : (
          <span className="rounded-md border border-blue-300/30 bg-blue-400/10 px-3 py-2 text-center text-sm font-semibold text-blue-200">
            {asset.kind === "pdf" ? "PDF" : "Preview unavailable"}
          </span>
        )}
      </a>
      <figcaption className="p-3 text-xs">
        <p title={asset.name} className="truncate font-medium text-slate-200">{label ?? asset.name}</p>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-blue-300">
          <a href={asset.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2" aria-label={`Open ${asset.name} (opens in a new tab)`}>
            Open
          </a>
          {asset.downloadUrl && (
            <a href={asset.downloadUrl} className="underline underline-offset-2" aria-label={`Download ${asset.name}`}>
              Download
            </a>
          )}
        </div>
      </figcaption>
    </figure>
  );
}
