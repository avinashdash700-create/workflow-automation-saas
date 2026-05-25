export type FollowUpStatus = "Active" | "Warm" | "Follow Up Needed" | "Cold" | "New";

export function daysSince(date: string | null | undefined): number | null {
  if (!date) return null;
  const then = new Date(date).getTime();
  if (Number.isNaN(then)) return null;
  return Math.floor((Date.now() - then) / (1000 * 60 * 60 * 24));
}

export function getFollowUpStatus(lastContacted: string | null | undefined): FollowUpStatus {
  const d = daysSince(lastContacted);
  if (d === null) return "New";
  if (d <= 7) return "Active";
  if (d <= 14) return "Warm";
  if (d <= 30) return "Follow Up Needed";
  return "Cold";
}

// Sorting weight: Cold first, then Follow Up Needed, then Warm
export const ATTENTION_RANK: Record<FollowUpStatus, number> = {
  Cold: 0,
  "Follow Up Needed": 1,
  Warm: 2,
  New: 3,
  Active: 4,
};

export function statusBadgeClasses(status: FollowUpStatus): string {
  switch (status) {
    case "Active":
      return "bg-green-100 text-green-700 border-green-200";
    case "Warm":
      return "bg-yellow-100 text-yellow-800 border-yellow-200";
    case "Follow Up Needed":
      return "bg-orange-100 text-orange-700 border-orange-200";
    case "Cold":
      return "bg-red-100 text-red-700 border-red-200";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}
