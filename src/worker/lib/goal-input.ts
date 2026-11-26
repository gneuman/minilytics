/**
 * Who a server-side goal belongs to (POST /api/v1/goals).
 *
 * `visitor_id` (the ml_vid cookie) wins. Without it, an `email` the site already
 * sent with `minilytics('identify', { email })` finds the visitor — useful when
 * the goal happens on another tool (a booking page, a CRM) that only knows the
 * person's email. Emails are compared lower-cased, the same way identify stores them.
 */
export type GoalInput =
  | { ok: true; name: string; visitorId: string | null; email: string | null; props: string | null }
  | { ok: false; error: string };

const EMAIL = /^[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]{1,50}$/;

export function parseGoalInput(b: Record<string, unknown> | null): GoalInput {
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const name = s(b?.name)?.slice(0, 64) ?? null;
  const visitorId = s(b?.visitor_id);
  const rawEmail = s(b?.email)?.toLowerCase() ?? null;
  const email = rawEmail && EMAIL.test(rawEmail) ? rawEmail.slice(0, 200) : null;
  if (!name || (!visitorId && !email)) return { ok: false, error: 'name and visitor_id (or email) are required' };
  const props = b?.props && typeof b.props === 'object' ? JSON.stringify(b.props).slice(0, 1000) : null;
  return { ok: true, name, visitorId, email, props };
}
