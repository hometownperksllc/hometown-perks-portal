import { getSupabase } from "@/lib/supabase";

export interface AdRequest {
  id: string;
  user_id: string;
  business_name: string;
  status: string;
  promotion_title: string | null;
  promotion_details: string | null;
  uploaded_files: string[];
  preview_url: string | null;
  admin_notes: string | null;
  merchant_approval_status: string | null;
  merchant_feedback: string | null;
  approved_at: string | null;
  created_at: string;
  start_date: string | null;
  end_date: string | null;
}

export type SignedAdAsset = {
  name: string;
  url: string;
  kind: "image" | "pdf";
  downloadUrl: string;
};

export type SignedAdRequest = AdRequest & {
  assets: SignedAdAsset[];
  preview: SignedAdAsset | null;
  preview_path: string | null;
  hasUnavailableFiles: boolean;
};

const uuidPrefix = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}-/i;

async function signAsset(bucket: "ad-request-files" | "ad-previews", path: string): Promise<SignedAdAsset | null> {
  const storage = getSupabase().storage.from(bucket);
  const name = path.split("/").at(-1)?.replace(uuidPrefix, "") || "Attachment";
  const { data } = await storage.createSignedUrl(path, 3600);
  if (!data?.signedUrl) return null;

  const download = new URL(data.signedUrl);
  download.searchParams.set("download", name);
  return { name, url: data.signedUrl, kind: /\.pdf$/i.test(name) ? "pdf" : "image", downloadUrl: download.href };
}

export async function signedFiles(rows: AdRequest[]): Promise<SignedAdRequest[]> {
  return Promise.all(rows.map(async (row) => {
    const paths = row.uploaded_files ?? [];
    const [files, preview] = await Promise.all([
      Promise.all(paths.map((path) => signAsset("ad-request-files", path))),
      row.preview_url ? signAsset("ad-previews", row.preview_url) : null,
    ]);
    const assets = files.filter((file) => file !== null);
    return {
      ...row,
      uploaded_files: assets.map((asset) => asset.url),
      preview_url: preview?.url ?? null,
      assets,
      preview,
      preview_path: row.preview_url,
      hasUnavailableFiles: assets.length !== paths.length || Boolean(row.preview_url && !preview),
    };
  }));
}

export async function previousProofUploads(request: AdRequest) {
  const directory = `${request.user_id}/${request.id}`;
  const { data, error } = await getSupabase().storage.from("ad-previews").list(directory, {
    limit: 20, sortBy: { column: "created_at", order: "desc" },
  });
  if (error) throw error;
  const uploads = data.filter(file => file.id && /^[\w.-]+$/.test(file.name) &&
    /\.(?:png|webp|jpe?g|pdf)$/i.test(file.name) && `${directory}/${file.name}` !== request.preview_url);
  return Promise.all(uploads.map(async file => ({
    key: file.id,
    uploadedAt: file.created_at,
    asset: await signAsset("ad-previews", `${directory}/${file.name}`),
  })));
}
