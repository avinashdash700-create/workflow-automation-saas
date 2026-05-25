import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Users, BellRing, Sparkles, ArrowUpRight, Clock, Wand2, AlertCircle, ArrowRight, Settings2, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { useSession, userDisplayName } from "@/lib/auth";
import { ATTENTION_RANK, daysSince, getFollowUpStatus, statusBadgeClasses, type FollowUpStatus } from "@/lib/follow-up";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  callOutreachWebhook,
  getOutreachWebhook,
  setOutreachWebhook,
  logActivity,
  getRecentlyEngagedClientIds,
} from "@/lib/outreach";

export const Route = createFileRoute("/_app/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — ServeOS" }] }),
  component: Dashboard,
});

type Client = {
  id: string;
  name: string;
  email: string | null;
  tags: string[];
  notes: string | null;
  last_contacted: string | null;
};

type FollowUp = {
  id: string;
  reason: string;
  due_date: string | null;
  clients: { name: string } | null;
};

const URGENCY_BAR: Record<FollowUpStatus, string> = {
  Cold: "bg-red-500",
  "Follow Up Needed": "bg-orange-500",
  Warm: "bg-amber-400",
  Active: "bg-emerald-500",
  New: "bg-slate-300",
};

const ACTION_CTA: Partial<Record<FollowUpStatus, { label: string; classes: string }>> = {
  Warm: {
    label: "Check In",
    classes: "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100 hover:text-amber-900",
  },
  "Follow Up Needed": {
    label: "Send Follow-Up",
    classes: "bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100 hover:text-orange-800",
  },
  Cold: {
    label: "Re-Engage",
    classes: "bg-red-50 text-red-700 border-red-200 hover:bg-red-100 hover:text-red-800",
  },
};
const DEFAULT_CTA = { label: "Draft Follow-Up", classes: "" };

function Dashboard() {
  const { user } = useSession();
  const [allClients, setAllClients] = useState<Client[]>([]);
  const [engaged, setEngaged] = useState<Set<string>>(new Set());
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [draftCount, setDraftCount] = useState(0);
  const [generatingFor, setGeneratingFor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [webhookUrl, setWebhookUrl] = useState("");
  const [showWebhookConfig, setShowWebhookConfig] = useState(false);

  useEffect(() => {
    const saved = getOutreachWebhook();
    setWebhookUrl(saved);
    if (!saved) setShowWebhookConfig(true);
  }, []);

  const refresh = async () => {
    if (!user) return;
    const [{ data: c }, { data: f }, { count }, eng] = await Promise.all([
      supabase.from("clients").select("id, name, email, tags, notes, last_contacted").order("created_at", { ascending: false }),
      supabase.from("follow_ups").select("id, reason, due_date, clients(name)").eq("done", false).order("due_date", { ascending: true }).limit(5),
      supabase.from("outreach_drafts").select("id", { count: "exact", head: true }).eq("archived", false),
      getRecentlyEngagedClientIds(7),
    ]);
    setAllClients((c ?? []) as Client[]);
    setFollowUps((f ?? []) as unknown as FollowUp[]);
    setDraftCount(count ?? 0);
    setEngaged(eng);
    setLoading(false);
  };

  useEffect(() => { refresh(); }, [user]);

  useEffect(() => {
    if (!user) return;
    const ch = supabase
      .channel("dashboard-feed")
      .on("postgres_changes", { event: "*", schema: "public", table: "outreach_drafts" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "follow_ups" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "clients" }, refresh)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [user]);

  const recentClients = useMemo(() => allClients.slice(0, 5), [allClients]);

  const attention = useMemo(() => {
    return allClients
      .filter((c) => !engaged.has(c.id))
      .map((c) => ({ c, status: getFollowUpStatus(c.last_contacted), days: daysSince(c.last_contacted) }))
      .filter((x) => x.status === "Cold" || x.status === "Follow Up Needed" || x.status === "Warm")
      .sort((a, b) => ATTENTION_RANK[a.status] - ATTENTION_RANK[b.status]);
  }, [allClients, engaged]);

  const saveWebhook = () => {
    setOutreachWebhook(webhookUrl);
    toast.success("Webhook saved");
    setShowWebhookConfig(false);
  };

  const generateDraft = async (c: Client, status: FollowUpStatus, intent: string) => {
    if (!user) return;
    if (!webhookUrl) {
      toast.error("Please configure your n8n outreach webhook first");
      setShowWebhookConfig(true);
      return;
    }
    setGeneratingFor(c.id);
    try {
      const ai = await callOutreachWebhook(webhookUrl, {
        client_id: c.id,
        user_id: user.id,
        client_name: c.name,
        client_email: c.email,
        tags: c.tags,
        notes: c.notes,
        last_contacted: c.last_contacted,
        relationship_status: status,
        intent,
      });
      const { error } = await supabase.from("outreach_drafts").insert({
        user_id: user.id,
        client_id: c.id,
        subject: ai.subject,
        body: ai.body,
        tone: ai.tone,
        strategy: ai.strategy ?? intent,
        urgency: ai.urgency ?? (status === "Cold" ? "high" : "normal"),
      });
      if (error) {
        toast.error(error.message);
      } else {
        toast.success("AI outreach generated successfully");
        await logActivity({
          user_id: user.id,
          client_id: c.id,
          client_name: c.name,
          action_type: "outreach_generated",
          action_source: "dashboard",
          details: `Generated ${intent.toLowerCase()} outreach for ${c.name}`,
        });
        refresh();
      }
    } finally {
      setGeneratingFor(null);
    }
  };

  const stats = [
    { label: "Total Clients", value: allClients.length, icon: Users },
    { label: "Pending Follow Ups", value: attention.length, icon: BellRing, accent: attention.length > 0 },
    { label: "Outreach Drafts", value: draftCount, icon: Sparkles },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-8 animate-fade-in">
      {/* Header */}
      <section className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm font-medium text-primary">Welcome back, {userDisplayName(user)}</p>
          <h1 className="mt-1.5 text-4xl font-semibold tracking-tight text-foreground">
            Here's your day at a glance
          </h1>
          <p className="mt-2 text-[15px] text-muted-foreground">
            Your client activity and reminders, all in one place.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="gap-2" onClick={() => setShowWebhookConfig((v) => !v)}>
            <Settings2 className="h-4 w-4" /> Webhook
          </Button>
          <Button size="default" className="gap-2 shadow-sm" asChild>
            <Link to="/clients"><Sparkles className="h-4 w-4" /> Add a client</Link>
          </Button>
        </div>
      </section>

      {showWebhookConfig && (
        <Card className="border-border/60 shadow-[var(--shadow-soft)]">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">n8n Outreach Webhook</CardTitle>
            <CardDescription>
              All action buttons (Re-Engage, Check In, Send Follow-Up) call this webhook.
              It should return {`{ subject, body, tone, strategy, urgency }`}.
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

      {/* Compact KPI strip */}
      <section className="grid gap-3 sm:grid-cols-3">
        {stats.map((s) => (
          <Card
            key={s.label}
            className="group border-border/70 shadow-[var(--shadow-soft)] transition-all hover:shadow-[var(--shadow-elevated)] hover:-translate-y-0.5"
          >
            <CardContent className="flex items-center justify-between p-5">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-muted-foreground">{s.label}</p>
                <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums text-foreground">
                  {s.value}
                </p>
              </div>
              <div className={cn(
                "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors",
                s.accent ? "bg-orange-50 text-orange-600" : "bg-accent text-accent-foreground"
              )}>
                <s.icon className="h-4.5 w-4.5" />
              </div>
            </CardContent>
          </Card>
        ))}
      </section>

      {/* HERO: Clients Requiring Attention */}
      <Card className="overflow-hidden border-border/70 shadow-[var(--shadow-soft)]">
        <CardHeader className="flex flex-row items-start justify-between gap-4 border-b border-border/60 bg-gradient-to-b from-accent/40 to-transparent pb-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <CardTitle className="text-lg">Clients Requiring Attention</CardTitle>
              {attention.length > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">
                  {attention.length}
                </span>
              )}
            </div>
            <CardDescription className="mt-1">
              Clients with recent AI outreach are hidden automatically
            </CardDescription>
          </div>
          {attention.length > 0 && (
            <Button asChild variant="ghost" size="sm" className="shrink-0 gap-1 text-muted-foreground hover:text-foreground">
              <Link to="/follow-ups">View all <ArrowRight className="h-3.5 w-3.5" /></Link>
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-px">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-4 px-6 py-4">
                  <div className="h-10 w-1 rounded-full bg-muted animate-pulse" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-1/3 rounded bg-muted animate-pulse" />
                    <div className="h-3 w-1/4 rounded bg-muted animate-pulse" />
                  </div>
                  <div className="h-8 w-32 rounded bg-muted animate-pulse" />
                </div>
              ))}
            </div>
          ) : attention.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <BellRing className="h-5 w-5" />
              </div>
              <p className="mt-4 text-sm font-medium text-foreground">All client relationships are up to date.</p>
              <p className="mt-1 text-xs text-muted-foreground">Nothing needs your attention right now.</p>
            </div>
          ) : (
            <ul className="divide-y divide-border/60">
              {attention.map(({ c, status, days }) => (
                <li
                  key={c.id}
                  className="group flex items-center gap-4 px-6 py-4 transition-colors hover:bg-muted/40"
                >
                  <span
                    className={cn("h-10 w-1 rounded-full shrink-0", URGENCY_BAR[status])}
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-semibold text-foreground">{c.name}</p>
                      <Badge variant="outline" className={cn("font-medium text-[10.5px] px-1.5 py-0", statusBadgeClasses(status))}>
                        {status}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {c.last_contacted ? (
                        <>Last contacted {c.last_contacted}{days !== null && <> · <span className="font-medium text-foreground/70">{days} {days === 1 ? "day" : "days"} ago</span></>}</>
                      ) : (
                        "Never contacted"
                      )}
                    </p>
                  </div>
                  {(() => {
                    const cta = ACTION_CTA[status] ?? DEFAULT_CTA;
                    const busy = generatingFor === c.id;
                    return (
                      <Button
                        size="sm"
                        variant="outline"
                        className={cn(
                          "h-8 shrink-0 gap-1.5 px-3 text-xs font-medium opacity-90 transition-opacity hover:opacity-100",
                          cta.classes,
                        )}
                        disabled={busy}
                        onClick={() => generateDraft(c, status, cta.label)}
                      >
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                        {busy ? "Generating AI outreach..." : cta.label}
                      </Button>
                    );
                  })()}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Secondary: Recent + Alerts */}
      <section className="grid gap-5 lg:grid-cols-3">
        <Card className="border-border/70 shadow-[var(--shadow-soft)] lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">Recent Clients</CardTitle>
              <CardDescription className="mt-0.5">Your latest contacts</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm" className="gap-1 text-muted-foreground hover:text-foreground">
              <Link to="/clients">View all <ArrowUpRight className="h-3.5 w-3.5" /></Link>
            </Button>
          </CardHeader>
          <CardContent className="px-2 pb-2">
            <Table>
              <TableHeader>
                <TableRow className="border-border/60 hover:bg-transparent">
                  <TableHead className="h-9 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Name</TableHead>
                  <TableHead className="h-9 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Tags</TableHead>
                  <TableHead className="h-9 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Status</TableHead>
                  <TableHead className="h-9 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Last contacted</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentClients.map((c) => {
                  const status = engaged.has(c.id) ? ("Active" as FollowUpStatus) : getFollowUpStatus(c.last_contacted);
                  return (
                    <TableRow key={c.id} className="border-border/60 transition-colors hover:bg-muted/40">
                      <TableCell className="py-3">
                        <div className="text-sm font-medium text-foreground">{c.name}</div>
                        <div className="text-xs text-muted-foreground">{c.email}</div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {c.tags.map((t) => (
                            <Badge key={t} variant="secondary" className="font-normal bg-muted text-muted-foreground hover:bg-muted">{t}</Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn("font-medium", statusBadgeClasses(status))}>
                          {engaged.has(c.id) ? "Active Conversation" : status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{c.last_contacted ?? "—"}</TableCell>
                    </TableRow>
                  );
                })}
                {!loading && recentClients.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={4} className="py-12 text-center">
                      <div className="flex flex-col items-center gap-2">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                          <Users className="h-4 w-4 text-muted-foreground" />
                        </div>
                        <p className="text-sm text-muted-foreground">
                          No clients yet. <Link to="/clients" className="font-medium text-primary hover:underline">Add your first client</Link>
                        </p>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card className="border-border/70 shadow-[var(--shadow-soft)]">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Follow Up Alerts</CardTitle>
            <CardDescription className="mt-0.5">Don't let these slip</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {followUps.map((f) => (
              <div key={f.id} className="flex items-start gap-3 rounded-lg border border-border/60 p-3 transition-colors hover:bg-muted/40">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Clock className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-medium text-foreground">{f.clients?.name ?? "—"}</p>
                    {f.due_date && <Badge variant="outline" className="shrink-0 text-[10.5px] font-normal">{f.due_date}</Badge>}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{f.reason}</p>
                </div>
              </div>
            ))}
            {followUps.length === 0 && (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <AlertCircle className="h-5 w-5 text-muted-foreground/60" />
                <p className="mt-2 text-xs text-muted-foreground">No pending alerts.</p>
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
