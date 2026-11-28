import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { EnglishLevel, ExplanationLanguage } from "@/lib/ai/prompts/teacher";

export interface UserSettings {
  english_level: EnglishLevel;
  explanation_language: ExplanationLanguage;
  notifications_enabled: boolean;
  notify_time: string;
  timezone: string;
}

export const DEFAULT_SETTINGS: UserSettings = {
  english_level: "intermediate",
  explanation_language: "ja",
  notifications_enabled: false,
  notify_time: "20:00",
  timezone: "Asia/Tokyo",
};

export async function loadSettings(supabase: SupabaseClient, userId: string): Promise<UserSettings> {
  const { data } = await supabase
    .from("user_settings")
    .select("english_level, explanation_language, notifications_enabled, notify_time, timezone")
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) return DEFAULT_SETTINGS;
  return {
    ...data,
    notify_time: String(data.notify_time).slice(0, 5),
  } as UserSettings;
}
