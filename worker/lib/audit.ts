// Security log (10 Dec 2026): sign-ins and their failures, password / email changes, the second factor and API keys.
// Users read their own events (GET /api/me/security-log); instance admins read all (GET /api/admin/audit-log).
// Kept 180 days (daily cron). Writing never fails the request.
import type { Context } from "hono";
import type { AppEnv } from "./auth";
import { newId, now } from "./util";

export type AuditAction =
  | "login.success"
  | "login.fail"
  | "login.mfa_fail"
  | "login.locked"
  | "password.change"
  | "password.fail"
  | "email.change"
  | "mfa.setup"
  | "mfa.enable"
  | "mfa.replace"
  | "mfa.disable"
  | "mfa.recovery"
  | "mfa.recovery_used"
  | "mfa.fail"
  | "apikey.create"
  | "apikey.delete";

export interface AuditEntry {
  id: string;
  at: number;
  userId: string | null;
  actor: string | null;
  action: string;
  ip: string | null;
  userAgent: string | null;
  data: Record<string, unknown> | null;
}

/** Who did it: "session", "device", "api_key:<id>", or "anonymous" for sign-in attempts. */
function actorOf(c: Context<AppEnv>): string {
  const auth = c.get("auth");
  if (auth === "api_key") return `api_key:${c.get("apiKeyId")}`;
  return auth ?? "anonymous";
}

export async function audit(c: Context<AppEnv>, action: AuditAction, userId: string | null, data?: Record<string, unknown>): Promise<void> {
  try {
    await c.env.DB.prepare("INSERT INTO audit_log (id, at, user_id, actor, action, ip, user_agent, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(
        newId("aud_"),
        now(),
        userId,
        actorOf(c),
        action,
        c.req.header("cf-connecting-ip") ?? null,
        (c.req.header("user-agent") ?? "").slice(0, 200) || null,
        data ? JSON.stringify(data) : null,
      )
      .run();
  } catch (err) {
    console.error("audit log write failed", err);
  }
}

interface AuditRow {
  id: string;
  at: number;
  user_id: string | null;
  actor: string | null;
  action: string;
  ip: string | null;
  user_agent: string | null;
  data: string | null;
}

export function toAuditEntry(r: AuditRow): AuditEntry {
  let data: Record<string, unknown> | null = null;
  try {
    data = r.data ? JSON.parse(r.data) : null;
  } catch {
    data = null;
  }
  return { id: r.id, at: r.at, userId: r.user_id, actor: r.actor, action: r.action, ip: r.ip, userAgent: r.user_agent, data };
}

export async function listAudit(db: D1Database, opts: { userId?: string; before?: number; limit?: number }): Promise<AuditEntry[]> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const where = ["at < ?"];
  const binds: unknown[] = [opts.before ?? Number.MAX_SAFE_INTEGER];
  if (opts.userId) where.push("user_id = ?") && binds.push(opts.userId);
  const { results } = await db
    .prepare(`SELECT * FROM audit_log WHERE ${where.join(" AND ")} ORDER BY at DESC LIMIT ?`)
    .bind(...binds, limit)
    .all<AuditRow>();
  return results.map(toAuditEntry);
}
