import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { publicSupabaseConfig } from "./supabase-config";

let client: SupabaseClient | undefined;

export function getSupabase() {
  if (!client) {
    const { url, key } = publicSupabaseConfig();
    client = createClient(url, key);
  }
  return client;
}
