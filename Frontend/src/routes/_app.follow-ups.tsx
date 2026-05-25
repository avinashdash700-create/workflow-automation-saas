import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Clock, Sparkles, Copy, Pencil, Send, CheckCircle2, Settings2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/auth";
import { toast } from "sonner";
import { daysSince, getFollowUpStatus } from "@/lib/follow-up";
import { cn } from "@/lib/utils";
import { logActivity } from "@/lib/outreach";

export const Route = createFileRoute("/_app/follow-ups")({
  head: () => ({ meta: [{ title: "Follow Ups — ServeOS" }] }),
  component: FollowUpsPage,
});

type FollowUp = {
  id: string;
  reason: string;
  due_date: string | null;
  client_id: string | null;
  user_id: string;
  clients: { name: string; email: string | null; notes: string | null; last_contacted: string | null } | null;
};

type AIDraft = {
  subject: string;
  body: string;
  tone: string;
};

const WEBHOOK_KEY = "serveos_followup_webhook";

function FollowUpsPage() {
  const { user } = useSession();
  const [items, setItems] = useState<FollowUp[]>([]);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [showWebhookConfig, setShowWebhookConfig] = useState(false);
  const [generatingId, setGeneratingId] = useState<string | null>(null);

  const [activeFollowUp, setActiveFollowUp] = useState<FollowUp | null>(null);
  const [draft, setDraft] = useState<AIDraft | null>(null);
  const [editing, setEditing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(WEBHOOK_KEY);
    if (saved) setWebhookUrl(saved);
    else setShowWebhookConfig(true);
  }, []);

  const load = async () => {
    const { data, error } = await supabase
      .from("follow_ups")
      .select("id, reason, due_date, client_id, user_id, clients(name, email, notes, last_contacted)")
      .eq("done", false)
      .order("due_date", { ascending: true });
    if (error) toast.error(error.message);
    else setItems((data ?? []) as unknown as FollowUp[]);
  };

  useEffect(() => {
    if (user) load();
  }, [user]);

  const saveWebhook = () => {
    localStorage.setItem(WEBHOOK_KEY, webhookUrl);
    toast.success("Webhook saved");
    setShowWebhookConfig(false);
  };

  const inferTone = (f: FollowUp): string => {
    const status = getFollowUpStatus(f.clients?.last_contacted);
    if (status === "Cold") return "re-engagement";
    if (status === "Follow Up Needed") return "direct";
    if (status === "Warm") return "friendly";
    return "professional";
  };

  const generateFollowUp = async (f: FollowUp) => {
    if (!webhookUrl) {
      toast.error("Please configure your n8n webhook URL first");
      setShowWebhookConfig(true);
      return;
    }
    setGeneratingId(f.id);
    const tone = inferTone(f);
    const days = daysSince(f.clients?.last_contacted);

    const payload = {
      follow_up_id: f.id,
      client_id: f.client_id,
      user_id: f.user_id,
      reason: f.reason,
      due_date: f.due_date,
      client_name: f.clients?.name,
      client_email: f.clients?.email,
      client_notes: f.clients?.notes,
      last_contacted: f.clients?.last_contacted,
      days_since_contact: days,
      relationship_status: getFollowUpStatus(f.clients?.last_contacted),
      suggested_tone: tone,
      timestamp: new Date().toISOString(),
    };

    let aiDraft: AIDraft | null = null;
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
              aiDraft = {
                subject: d.subject ?? `Following up with ${f.clients?.name ?? "you"}`,
                body: d.body ?? "",
                tone: d.tone ?? tone,
              };
            }
          } catch {
            /* not JSON */
          }
        }
      }
    } catch (err) {
      console.warn("Webhook fetch failed (likely CORS), using fallback draft", err);
    }

    // Fallback if webhook returns nothing or CORS blocks response
    if (!aiDraft) {
      const name = f.clients?.name ?? "there";
      aiDraft = {
        subject: `Following up with ${name}`,
        body: `Hi ${name},\n\n${f.reason}\n\n${
          days !== null ? `It's been about ${days} day${days === 1 ? "" : "s"} since we last connected. ` : ""
        }I wanted to check in and see how things are going on your end.\n\nLet me know if there's anything I can help with.\n\nBest,`,
        tone,
      };
    }

    setActiveFollowUp(f);
    setDraft(aiDraft);
    setEditing(false);
    setModalOpen(true);
    setGeneratingId(null);
    toast.success("AI follow-up ready");
    if (user) {
      await logActivity({
        user_id: user.id,
        client_id: f.client_id,
        client_name: f.clients?.name ?? null,
        action_type: "followup_generated",
        action_source: "followups_page",
        details: `Generated AI follow-up for ${f.clients?.name ?? "client"}`,
      });
    }
  };

  const copyDraft = async () => {
    if (!draft) return;
    await navigator.clipboard.writeText(`Subject: ${draft.subject}\n\n${draft.body}`);
    toast.success("Copied to clipboard");
  };

  const sendDraft = async () => {
    if (!draft || !activeFollowUp || !user) return;
    const { error } = await supabase.from("outreach_drafts").insert({
      user_id: user.id,
      client_id: activeFollowUp.client_id,
      subject: draft.subject,
      body: draft.body,
      tone: draft.tone,
    });
    if (error) return toast.error(error.message);
    toast.success("Saved to Outreach Drafts");
    await logActivity({
      user_id: user.id,
      client_id: activeFollowUp.client_id,
      client_name: activeFollowUp.clients?.name ?? null,
      action_type: "draft_sent",
      action_source: "followups_page",
      details: `Saved follow-up draft for ${activeFollowUp.clients?.name ?? "client"}`,
    });
  };

  const markCompleted = async () => {
    if (!activeFollowUp || !user) return;
    const { error } = await supabase.from("follow_ups").update({ done: true }).eq("id", activeFollowUp.id);
    if (error) return toast.error(error.message);
    toast.success("Follow-up completed");
    await logActivity({
      user_id: user.id,
      client_id: activeFollowUp.client_id,
      client_name: activeFollowUp.clients?.name ?? null,
      action_type: "followup_completed",
      action_source: "followups_page",
      details: `Marked follow-up completed for ${activeFollowUp.clients?.name ?? "client"}`,
    });
    setModalOpen(false);
    load();
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Follow Ups</h1>
          <p className="mt-1 text-sm text-muted-foreground">AI-powered follow-up workflow.</p>
        </div>
        <Button variant="outline" size="sm" className="gap-2" onClick={() => setShowWebhookConfig((v) => !v)}>
          <Settings2 className="h-4 w-4" /> Webhook
        </Button>
      </div>

      {showWebhookConfig && (
        <Card className="border-border/60 shadow-[var(--shadow-soft)]">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">n8n Webhook URL</CardTitle>
            <CardDescription>
              Paste your n8n webhook. It receives follow-up context and should return {`{ subject, body, tone }`}.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex gap-2">
            <Input
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://your-n8n.cloud/webhook/..."
            />
            <Button onClick={saveWebhook}>Save</Button>
          </CardContent>
        </Card>
      )}

      <Card className="border-border/60 shadow-[var(--shadow-soft)]">
        <CardHeader>
          <CardTitle>Upcoming</CardTitle>
          <CardDescription>{items.length} reminders</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {items.map((f) => {
            const status = getFollowUpStatus(f.clients?.last_contacted);
            const isGen = generatingId === f.id;
            return (
              <div key={f.id} className="flex items-center gap-4 rounded-lg border border-border/60 p-4 transition-colors hover:bg-muted/40">
                <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Clock className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-medium truncate">{f.clients?.name ?? "—"}</p>
                    <Badge variant="outline" className="text-[10.5px]">{status}</Badge>
                  </div>
                  <p className="text-sm text-muted-foreground truncate">{f.reason}</p>
                </div>
                {f.due_date && <Badge variant="outline" className="shrink-0">{f.due_date}</Badge>}
                <Button
                  size="sm"
                  className="gap-1.5 shrink-0 bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm hover:from-indigo-500 hover:to-violet-500 hover:shadow-md transition-all"
                  disabled={isGen}
                  onClick={() => generateFollowUp(f)}
                >
                  <Sparkles className="h-4 w-4" />
                  {isGen ? "Generating…" : "Generate Follow-Up"}
                </Button>
              </div>
            );
          })}
          {items.length === 0 && (
            <p className="py-10 text-center text-sm text-muted-foreground">All client relationships are up to date.</p>
          )}
        </CardContent>
      </Card>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-xl gap-0 p-0 overflow-hidden">
          <DialogHeader className="px-6 pt-6 pb-4 border-b border-border/60">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-indigo-500 to-violet-600 text-white">
                <Sparkles className="h-3.5 w-3.5" />
              </div>
              <DialogTitle className="text-base">AI Follow-Up Draft</DialogTitle>
              {draft?.tone && (
                <Badge
                  variant="outline"
                  className={cn(
                    "ml-auto capitalize text-[10.5px] font-medium",
                    "bg-indigo-50 text-indigo-700 border-indigo-200",
                  )}
                >
                  {draft.tone}
                </Badge>
              )}
            </div>
            <DialogDescription className="text-xs">
              For {activeFollowUp?.clients?.name}
            </DialogDescription>
          </DialogHeader>

          <div className="px-6 py-4 space-y-3 max-h-[55vh] overflow-y-auto">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">Subject</Label>
              <Input
                value={draft?.subject ?? ""}
                readOnly={!editing}
                onChange={(e) => draft && setDraft({ ...draft, subject: e.target.value })}
                className={cn(!editing && "bg-muted/40")}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">Message</Label>
              <Textarea
                value={draft?.body ?? ""}
                readOnly={!editing}
                onChange={(e) => draft && setDraft({ ...draft, body: e.target.value })}
                rows={10}
                className={cn("resize-none font-normal leading-relaxed", !editing && "bg-muted/40")}
              />
            </div>
          </div>

          <div className="sticky bottom-0 flex items-center justify-between gap-2 border-t border-border/60 bg-background px-6 py-3">
            <div className="flex gap-1.5">
              <Button variant="ghost" size="sm" className="gap-1.5" onClick={copyDraft}>
                <Copy className="h-3.5 w-3.5" /> Copy
              </Button>
              <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => setEditing((v) => !v)}>
                <Pencil className="h-3.5 w-3.5" /> {editing ? "Done" : "Edit"}
              </Button>
            </div>
            <div className="flex gap-1.5">
              <Button variant="outline" size="sm" className="gap-1.5" onClick={markCompleted}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Mark Completed
              </Button>
              <Button
                size="sm"
                className="gap-1.5 bg-gradient-to-r from-indigo-600 to-violet-600 text-white hover:from-indigo-500 hover:to-violet-500"
                onClick={sendDraft}
              >
                <Send className="h-3.5 w-3.5" /> Send
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
