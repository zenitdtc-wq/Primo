import { supabase } from '@/lib/supabase';

/** P10 Deel B — aggregated reach per post (no person data). RLS: only members of that venue can read post_stats. */
export interface PostReach {
  recipients: number;
  push_sent: number;
  opened: number;
  viewed: number;
}

export async function loadPostReach(venueId: string): Promise<Record<string, PostReach>> {
  const { data, error } = await supabase
    .from('post_stats')
    .select('post_id, recipients, push_sent, opened, viewed')
    .eq('venue_id', venueId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error || !Array.isArray(data)) return {};
  const out: Record<string, PostReach> = {};
  for (const row of data as Array<PostReach & { post_id: string }>) {
    out[row.post_id] = {
      recipients: Number(row.recipients) || 0,
      push_sent: Number(row.push_sent) || 0,
      opened: Number(row.opened) || 0,
      viewed: Number(row.viewed) || 0,
    };
  }
  return out;
}
