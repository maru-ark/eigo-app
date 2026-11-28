"use client";

import { apiFetch } from "@/lib/fetcher";

export interface ServerMessage {
  id: string | null;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export interface ChatResponse {
  conversationId: string;
  userMessage: ServerMessage;
  reply: ServerMessage;
}

export function sendChat(params: {
  conversationId: string;
  clientMessageId: string;
  text: string;
  mode: "text" | "voice";
}) {
  return apiFetch<ChatResponse>("/api/chat", { method: "POST", body: JSON.stringify(params) });
}

export function newId() {
  return crypto.randomUUID();
}
