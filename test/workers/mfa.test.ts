import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { base32Decode, base32Encode, hotp, matchTotp, stepOf } from "../../worker/lib/mfa";
import { makeCall } from "./app-helpers";

// Security hardening (10 Dec 2026, studioflare report rp_uUM2zP2OubQl6DFn): password / email changes only from a web
// session with the current password (throttled), two-step verification (TOTP + recovery codes, off by default), HSTS,
// audit log. API keys, MCP and scheduled posts keep working. Own D1 instance (MFA_DB).

const sent: Array<{ to: string; text: string }> = [];
const EMAIL = { send: async (m: { to: string; text: string }) => void sent.push(m) } as unknown as SendEmail;
const E = { ...env, DB: env.MFA_DB, EMAIL, EMAIL_FROM: "Postflare <login@pf.test>" } as unknown as Env;
const call = makeCall(E);
const PW = "password123";

let n = 0;
const ip = () => ({ "cf-connecting-ip": `10.60.${Math.floor(++n / 250)}.${n % 250}` });
const login = (body: Record<string, unknown>) => call(null, "/api/auth/login", { body: { email: "ada@example.com", password: PW, ...body }, headers: ip() });

let owner: { cookie: string };
let key: string;
let userId: string;
let secret: Uint8Array;

/** A code of the secret `offset` steps from now; resets the replay guard so tests can reuse steps. */
async function code(offset = 0) {
  await E.DB.prepare("UPDATE user_mfa SET last_step = 0").run();
  return hotp(secret, stepOf() + offset);
}

beforeAll(async () => {
  const setup = await call(null, "/api/auth/setup", { body: { name: "Ada", email: "ada@example.com", password: PW } });
  expect(setup.status, setup.text).toBe(200);
  owner = { cookie: setup.cookie! };
  userId = (await call(owner, "/api/me")).json.user.id;
  const k = await call(owner, "/api/keys", { body: { name: "agent" } });
  expect(k.status).toBe(201);
  key = k.json.token;
});

describe("TOTP", () => {
  it("matches the RFC 6238 test vector (SHA-1, 8 digits)", async () => {
    const s = new TextEncoder().encode("12345678901234567890");
    expect(await hotp(s, Math.floor(59 / 30), 8)).toBe("94287082");
    expect(await hotp(s, Math.floor(1111111109 / 30), 8)).toBe("07081804");
    expect(base32Decode(base32Encode(s))).toEqual(s);
  });

  it("accepts ±1 step of clock drift, not more", async () => {
    const s = crypto.getRandomValues(new Uint8Array(20));
    const t = Date.now();
    expect(await matchTotp(s, await hotp(s, stepOf(t) - 1), t)).toBe(stepOf(t) - 1);
    expect(await matchTotp(s, await hotp(s, stepOf(t) + 2), t)).toBeNull();
  });
});

describe("HSTS", () => {
  it("is sent on every response off localhost", async () => {
    expect((await call(null, "/api/auth/status")).headers.get("strict-transport-security")).toBe("max-age=31536000; includeSubDomains");
  });
});

describe("password and email changes", () => {
  it("an API key cannot change the password or the email, only the name", async () => {
    const pw = await call({ token: key }, "/api/me/password", { body: { current: PW, next: "hijacked-pw" } });
    expect(pw.status).toBe(403);
    expect(pw.json.code).toBe("session_required");
    expect((await call({ token: key }, "/api/auth/password", { body: { current: PW, next: "hijacked-pw" } })).status).toBe(403);
    expect((await call({ token: key }, "/api/me", { method: "PATCH", body: { email: "evil@example.com", currentPassword: PW } })).status).toBe(403);
    const name = await call({ token: key }, "/api/me", { method: "PATCH", body: { name: "Ada L" } });
    expect(name.status).toBe(200);
    expect(name.json.email).toBe("ada@example.com");
    expect((await login({})).status).toBe(200);
  });

  it("throttles the current password check: 5 wrong tries lock it for 15 minutes", async () => {
    for (let i = 0; i < 5; i++) expect((await call(owner, "/api/me/password", { body: { current: `wrong-${i}`, next: "password456" } })).status).toBe(400);
    expect((await call(owner, "/api/me/password", { body: { current: PW, next: "password456" } })).status).toBe(429);
    expect((await call(owner, "/api/me", { method: "PATCH", body: { email: "ada2@example.com", currentPassword: PW } })).status).toBe(429);
    await E.DB.prepare("DELETE FROM settings WHERE key LIKE 'pw_fail:%'").run();
  });

  it("a web session changes them with the current password; API keys keep working", async () => {
    const res = await call(owner, "/api/me/password", { body: { current: PW, next: "password456" } });
    expect(res.status).toBe(200);
    expect((await call(owner, "/api/me")).status).toBe(401);
    owner = { cookie: res.cookie! };
    expect((await call(owner, "/api/me/password", { body: { current: "password456", next: PW } })).status).toBe(200);
    owner = { cookie: (await login({})).cookie! };
    expect((await call({ token: key }, "/api/posts")).status).toBe(200);
  });
});

describe("two-step verification", () => {
  it("is off by default and only managed from a web session", async () => {
    expect((await call(owner, "/api/me/mfa")).json).toEqual({ enabled: false, pending: false, enabledAt: null, recoveryLeft: 0 });
    expect((await call({ token: key }, "/api/me/mfa/setup", { body: {} })).status).toBe(403);
    expect((await call({ token: key }, "/api/me/mfa")).status).toBe(403);
  });

  let recovery: string[];
  let device: string;

  it("setup → enable with a code: other sessions and app devices sign out, API keys keep working", async () => {
    const other = { cookie: (await login({})).cookie! };
    device = (await call(null, "/api/auth/device", { body: { email: "ada@example.com", password: PW, deviceName: "iPhone" }, headers: ip() })).json.token;
    const setup = await call(owner, "/api/me/mfa/setup", { body: {} });
    expect(setup.status).toBe(201);
    expect(setup.json.otpauth).toMatch(/^otpauth:\/\/totp\/Postflare%3Aada%40example\.com\?secret=[A-Z2-7]+&issuer=Postflare/);
    secret = base32Decode(setup.json.secret);
    const row = await E.DB.prepare("SELECT secret_enc FROM user_mfa WHERE user_id = ?").bind(userId).first<{ secret_enc: string }>();
    expect(row!.secret_enc).not.toContain(setup.json.secret);
    // Pending: sign-in does not ask for a code yet.
    expect((await login({})).status).toBe(200);
    expect((await call(owner, "/api/me/mfa/enable", { body: { code: "000000" } })).status).toBe(400);
    const en = await call(owner, "/api/me/mfa/enable", { body: { code: await code() } });
    expect(en.status, en.text).toBe(200);
    expect(en.json).toMatchObject({ enabled: true, recoveryLeft: 10 });
    recovery = en.json.recoveryCodes;
    expect(recovery).toHaveLength(10);
    expect((await call(owner, "/api/me")).status).toBe(200);
    expect((await call(other, "/api/me")).status).toBe(401);
    expect((await call({ token: device }, "/api/me")).status).toBe(401);
    expect((await call({ token: key }, "/api/me")).status).toBe(200);
    const mcp = await call({ token: key }, "/mcp", { body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_accounts", arguments: {} } } });
    expect(mcp.status).toBe(200);
    expect(mcp.json.result.isError).toBeFalsy();
  });

  it("password sign-in needs a code; a code works once", async () => {
    const none = await login({});
    expect(none.status).toBe(401);
    expect(none.json.code).toBe("mfa_required");
    expect(none.cookie).toBeUndefined();
    expect((await login({ otp: "123456" })).status).toBe(401);
    const c = await code();
    const ok = await login({ otp: c });
    expect(ok.status).toBe(200);
    expect(ok.cookie).toBeTruthy();
    expect((await login({ otp: c })).json.error).toMatch(/just used/);
    // Wrong password with a right code is still a wrong password.
    expect((await login({ password: "nope-nope", otp: await code() })).json.error).toBe("Wrong email or password");
  });

  it("the iOS app's password sign-in needs it too", async () => {
    const d = await call(null, "/api/auth/device", { body: { email: "ada@example.com", password: PW, deviceName: "iPhone" }, headers: ip() });
    expect(d.status).toBe(401);
    expect(d.json.code).toBe("mfa_required");
    const ok = await call(null, "/api/auth/device", { body: { email: "ada@example.com", password: PW, otp: await code(), deviceName: "iPhone" }, headers: ip() });
    expect(ok.status).toBe(200);
  });

  it("a recovery code signs in once", async () => {
    expect((await login({ otp: recovery[0].toUpperCase() })).status).toBe(200);
    expect((await login({ otp: recovery[0] })).status).toBe(401);
    expect((await call(owner, "/api/me/mfa")).json.recoveryLeft).toBe(9);
  });

  it("an email sign-in link needs the code before it is used up", async () => {
    expect((await call(owner, "/api/admin/email", { method: "PATCH", body: { enabled: true } })).status).toBe(200);
    sent.length = 0;
    expect((await call(null, "/api/auth/magic-link", { body: { email: "ada@example.com" }, headers: ip() })).status).toBe(200);
    const token = sent[0].text.match(/\/auth\/link#([\w-]+)/)![1];
    const r = await call(null, "/api/auth/magic-link/verify", { body: { token } });
    expect(r.status).toBe(401);
    expect(r.json.code).toBe("mfa_required");
    expect((await call(null, "/api/auth/magic-link/verify", { body: { token, otp: "111111" } })).status).toBe(401);
    const ok = await call(null, "/api/auth/magic-link/verify", { body: { token, otp: await code() } });
    expect(ok.status, ok.text).toBe(200);
    expect(ok.cookie).toBeTruthy();
  });

  it("new recovery codes and turning it off need a code", async () => {
    expect((await call(owner, "/api/me/mfa/recovery", { body: {} })).status).toBe(401);
    const rc = await call(owner, "/api/me/mfa/recovery", { body: { otp: await code() } });
    expect(rc.json.recoveryCodes).toHaveLength(10);
    expect((await login({ otp: recovery[1] })).status).toBe(401);
    expect((await call(owner, "/api/me/mfa/disable", { body: { otp: "" } })).status).toBe(401);
    expect((await call(owner, "/api/me/mfa/disable", { body: { otp: await code() } })).json.enabled).toBe(false);
    expect((await login({})).status).toBe(200);
  });

  it("wrong codes are throttled per user (10 per 15 minutes)", async () => {
    await call(owner, "/api/me/mfa/setup", { body: {} }).then(async (s) => {
      secret = base32Decode(s.json.secret);
      expect((await call(owner, "/api/me/mfa/enable", { body: { code: await code() } })).status).toBe(200);
    });
    for (let i = 0; i < 10; i++) await login({ otp: "000000" });
    expect((await login({ otp: await code() })).status).toBe(429);
    await E.DB.prepare("DELETE FROM settings WHERE key LIKE 'mfa_fail:%'").run();
  });

  it("an instance admin can turn it off for a user who lost their phone", async () => {
    const users = (await call(owner, "/api/users")).json;
    expect(users.find((u: { id: string }) => u.id === userId).mfa).toBe(true);
    expect((await call({ token: key }, `/api/users/${userId}/mfa`, { method: "DELETE" })).status).toBe(403);
    expect((await call(owner, `/api/users/${userId}/mfa`, { method: "DELETE" })).status).toBe(200);
    expect((await call(owner, "/api/me/mfa")).json.enabled).toBe(false);
  });
});

describe("audit log", () => {
  it("records sign-ins, failures, password and two-step changes for the user; not readable with an API key", async () => {
    const log = await call(owner, "/api/me/security-log?limit=200");
    const actions = new Set(log.json.items.map((e: { action: string }) => e.action));
    for (const a of ["login.success", "login.fail", "login.mfa_fail", "password.change", "password.fail", "mfa.setup", "mfa.enable", "mfa.disable", "mfa.recovery", "mfa.recovery_used", "apikey.create"]) {
      expect(actions, a).toContain(a);
    }
    expect(log.json.items.some((e: { ip: string | null }) => e.ip?.startsWith("10.60."))).toBe(true);
    expect((await call({ token: key }, "/api/me/security-log")).status).toBe(403);
    expect((await call(owner, "/api/admin/audit-log")).json.items.length).toBeGreaterThan(5);
  });
});
