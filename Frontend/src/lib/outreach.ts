import { supabase } from "@/integrations/supabase/client";

export const OUTREACH_WEBHOOK_KEY = "serveos_outreach_webhook";
export const FOLLOWUP_WEBHOOK_KEY = "serveos_followup_webhook";

export type AIOutreach = {
  subject: string;
  body: string;
  tone: string;
  strategy?: string;
  urgency?: string;
};

export type OutreachContext = {
  client_id: string;
  user_id: string;
  client_name: string;
  client_email?: string | null;
  tags?: string[];
  notes?: string | null;
  last_contacted?: string | null;
  relationship_status?: string;
  intent?: string; // "Re-Engage" | "Check In" | "Send Follow-Up"
};

export function getOutreachWebhook(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(OUTREACH_WEBHOOK_KEY) || "";
}

export function setOutreachWebhook(url: string) {
  localStorage.setItem(OUTREACH_WEBHOOK_KEY, url);
}

export async function callOutreachWebhook(
  webhookUrl: string,
  ctx: OutreachContext,
): Promise<AIOutreach> {
  const payload = { ...ctx, timestamp: new Date().toISOString() };
  let ai: AIOutreach | null = null;
  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const text = await res.text();
      if (text) {
        try {
          const json = JSON.parse(text);
          const d = Array.isArray(json) ? json[0] : json;
          if (d?.subject || d?.body) {
            ai = {
              subject: d.subject ?? `Reaching out to ${ctx.client_name}`,
              body: d.body ?? "",
              tone: d.tone ?? "professional",
              strategy: d.strategy,
              urgency: d.urgency,
            };
          }
        } catch {/* not JSON */}
      }
    }
  } catch (err) {
    console.warn("Outreach webhook failed (likely CORS)", err);
  }

  // Fallback so UI still flows
  if (!ai) {
    ai = {
      subject: `${ctx.intent ?? "Checking in"} — ${ctx.client_name}`,
      body: `Hi ${ctx.client_name},\n\nI wanted to ${
        ctx.intent === "Re-Engage"
          ? "reconnect after some time apart"
          : ctx.intent === "Send Follow-Up"
            ? "follow up on our last conversation"
            : "check in and see how things are going"
      }. Let me know if there's anything I can help with.\n\nBest,`,
      tone:
        ctx.relationship_status === "Cold"
          ? "re-engagement"
          : ctx.relationship_status === "Warm"
            ? "friendly"
            : "professional",
      strategy: ctx.intent ?? "general",
      urgency: ctx.relationship_status === "Cold" ? "high" : "normal",
    };
  }
  return ai;
}

export type ActionType =
  | "outreach_generated"
  | "followup_generated"
  | "draft_edited"
  | "draft_sent"
  | "draft_archived"
  | "followup_completed"
  | "client_added"
  | "client_updated"
  | "client_deleted";

export type ActionSource =
  | "dashboard"
  | "outreach_page"
  | "followups_page"
  | "clients_page"
  | "ai_workflow";

export async function logActivity(params: {
  user_id: string;
  client_id?: string | null;
  client_name?: string | null;
  action_type: ActionType;
  action_source: ActionSource;
  details: string;
}) {
  try {
    await supabase.from("activity_history").insert({
      user_id: params.user_id,
      client_id: params.client_id ?? null,
      client_name: params.client_name ?? null,
      action_type: params.action_type,
      action_source: params.action_source,
      details: params.details,
    });
  } catch (e) {
    console.warn("Failed to log activity", e);
  }
}

/** A client is "actively engaged" if an unarchived outreach draft was created in the last N days. */
export async function getRecentlyEngagedClientIds(days = 7): Promise<Set<string>> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from("outreach_drafts")
    .select("client_id, created_at, archived")
    .eq("archived", false)
    .gte("created_at", since);
  if (error || !data) return new Set();
  return new Set(data.map((r) => r.client_id).filter(Boolean) as string[]);
}
