import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Sparkles, Send, Pencil, RefreshCw, Archive, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/auth";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { callOutreachWebhook, getOutreachWebhook, logActivity } from "@/lib/outreach";

export const Route = createFileRoute("/_app/outreach")({
  head: () => ({ meta: [{ title: "Outreach Drafts — ServeOS" }] }),
  component: OutreachPage,
});

type Draft = {
  id: string;
  subject: string;
  tone: string | null;
  body: string | null;
  strategy: string | null;
  urgency: string | null;
  created_at: string;
  client_id: string | null;
  clients: { id: string; name: string; email: string | null; notes: string | null; tags: string[]; last_contacted: string | null } | null;
};

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

const URGENCY_STYLES: Record<string, string> = {
  high: "bg-red-50 text-red-700 border-red-200",
  normal: "bg-slate-50 text-slate-700 border-slate-200",
  low: "bg-emerald-50 text-emerald-700 border-emerald-200",
};

function OutreachPage() {
  const { user } = useSession();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBuf, setEditBuf] = useState<{ subject: string; body: string }>({ subject: "", body: "" });
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("outreach_drafts")
      .select("id, subject, tone, body, strategy, urgency, created_at, client_id, clients(id, name, email, notes, tags, last_contacted)")
      .eq("archived", false)
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    else setDrafts((data ?? []) as unknown as Draft[]);
    setLoading(false);
  };

  useEffect(() => {
    if (!user) return;
    load();
    const ch = supabase
      .channel("outreach-feed")
      .on("postgres_changes", { event: "*", schema: "public", table: "outreach_drafts" }, load)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [user]);

  const startEdit = (d: Draft) => {
    setEditingId(d.id);
    setEditBuf({ subject: d.subject, body: d.body ?? "" });
  };

  const saveEdit = async (d: Draft) => {
    if (!user) return;
    const { error } = await supabase
      .from("outreach_drafts")
      .update({ subject: editBuf.subject, body: editBuf.body })
      .eq("id", d.id);
    if (error) return toast.error(error.message);
    toast.success("Draft updated");
    await logActivity({
      user_id: user.id,
      client_id: d.client_id,
      client_name: d.clients?.name ?? null,
      action_type: "draft_edited",
      action_source: "outreach_page",
      details: `Edited outreach draft for ${d.clients?.name ?? "client"}`,
    });
    setEditingId(null);
    load();
  };

  const markSent = async (d: Draft) => {
    if (!user) return;
    const { error } = await supabase.from("outreach_drafts").update({ sent: true, archived: true }).eq("id", d.id);
    if (error) return toast.error(error.message);
    toast.success("Marked as sent");
    await logActivity({
      user_id: user.id,
      client_id: d.client_id,
      client_name: d.clients?.name ?? null,
      action_type: "draft_sent",
      action_source: "outreach_page",
      details: `Sent outreach draft to ${d.clients?.name ?? "client"}`,
    });
  };

  const archive = async (d: Draft) => {
    if (!user) return;
    const { error } = await supabase.from("outreach_drafts").update({ archived: true }).eq("id", d.id);
    if (error) return toast.error(error.message);
    toast.success("Draft archived");
    await logActivity({
      user_id: user.id,
      client_id: d.client_id,
      client_name: d.clients?.name ?? null,
      action_type: "draft_archived",
      action_source: "outreach_page",
      details: `Archived outreach draft for ${d.clients?.name ?? "client"}`,
    });
  };

  const regenerate = async (d: Draft) => {
    if (!user) return;
    const webhook = getOutreachWebhook();
    if (!webhook) {
      toast.error("Configure the n8n webhook on the Dashboard first");
      return;
    }
    if (!d.clients) return;
    setBusyId(d.id);
    try {
      const ai = await callOutreachWebhook(webhook, {
        client_id: d.clients.id,
        user_id: user.id,
        client_name: d.clients.name,
        client_email: d.clients.email,
        tags: d.clients.tags,
        notes: d.clients.notes,
        last_contacted: d.clients.last_contacted,
        intent: d.strategy ?? "Regenerate",
      });
      await supabase
        .from("outreach_drafts")
        .update({
          subject: ai.subject,
          body: ai.body,
          tone: ai.tone,
          strategy: ai.strategy ?? d.strategy,
          urgency: ai.urgency ?? d.urgency,
        })
        .eq("id", d.id);
      toast.success("AI outreach regenerated");
      await logActivity({
        user_id: user.id,
        client_id: d.client_id,
        client_name: d.clients?.name ?? null,
        action_type: "outreach_generated",
        action_source: "outreach_page",
        details: `Regenerated outreach draft for ${d.clients?.name ?? "client"}`,
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 animate-fade-in">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Outreach Drafts</h1>
        <p className="mt-1 text-sm text-muted-foreground">AI-generated messages, ready for your final touch.</p>
      </div>

      <div className="grid gap-4">
        {loading && (
          <div className="space-y-3">
            {[0,1].map((i) => <div key={i} className="h-48 rounded-lg bg-muted animate-pulse" />)}
          </div>
        )}

        {!loading && drafts.map((d) => {
          const isEditing = editingId === d.id;
          const busy = busyId === d.id;
          return (
            <Card key={d.id} className="border-border/60 shadow-[var(--shadow-soft)] transition-shadow hover:shadow-[var(--shadow-elevated)]">
              <CardHeader className="space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className="gap-1 bg-violet-50 text-violet-700 border-violet-200 text-[10.5px] font-medium">
                    <Sparkles className="h-3 w-3" /> AI generated
                  </Badge>
                  {d.tone && (
                    <Badge variant="outline" className="text-[10.5px] capitalize bg-indigo-50 text-indigo-700 border-indigo-200">{d.tone}</Badge>
                  )}
                  {d.strategy && (
                    <Badge variant="outline" className="text-[10.5px] capitalize">{d.strategy}</Badge>
                  )}
                  {d.urgency && (
                    <Badge variant="outline" className={cn("text-[10.5px] capitalize", URGENCY_STYLES[d.urgency] ?? "")}>
                      {d.urgency} urgency
                    </Badge>
                  )}
                  <span className="ml-auto text-[11px] text-muted-foreground">{timeAgo(d.created_at)}</span>
                </div>
                <div>
                  {isEditing ? (
                    <Input
                      value={editBuf.subject}
                      onChange={(e) => setEditBuf({ ...editBuf, subject: e.target.value })}
                      className="text-base font-semibold"
                    />
                  ) : (
                    <CardTitle className="text-base">{d.subject}</CardTitle>
                  )}
                  <CardDescription>To {d.clients?.name ?? "—"}</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {isEditing ? (
                  <Textarea
                    rows={9}
                    value={editBuf.body}
                    onChange={(e) => setEditBuf({ ...editBuf, body: e.target.value })}
                    className="resize-none leading-relaxed"
                  />
                ) : (
                  <p className="text-sm leading-relaxed text-foreground/80 whitespace-pre-wrap">{d.body}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  {isEditing ? (
                    <>
                      <Button size="sm" onClick={() => saveEdit(d)}>Save</Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>Cancel</Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" className="gap-1.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white" onClick={() => markSent(d)}>
                        <Send className="h-3.5 w-3.5" /> Send
                      </Button>
                      <Button size="sm" variant="outline" className="gap-1.5" onClick={() => startEdit(d)}>
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button size="sm" variant="outline" className="gap-1.5" disabled={busy} onClick={() => regenerate(d)}>
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                        {busy ? "Regenerating..." : "Regenerate"}
                      </Button>
                      <Button size="sm" variant="ghost" className="gap-1.5 text-muted-foreground" onClick={() => archive(d)}>
                        <Archive className="h-3.5 w-3.5" /> Archive
                      </Button>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}

        {!loading && drafts.length === 0 && (
          <Card className="border-dashed border-border/60">
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              No outreach drafts yet. Generate one from the Dashboard.
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
