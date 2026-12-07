import { describe, it, expect, afterAll } from "vitest";
import { query, closePool } from "./helpers.js";
import {
  signUp, loginWithPassword, userFromSession, issueToken, loginWithMagicToken, loginWithOtp, resetPassword,
  createSession, findUserByEmail,
} from "../lib/portal/auth.js";
import { loadScope } from "../lib/portal/policy.js";

afterAll(closePool);
let n = 0;
const em = () => `auth${Date.now()}_${n++}@example.test`;
const base = (over = {}) => ({ name: "Ama Mensah", email: em(), password: "correct horse", kind: "student", ...over });

describe("sign-up chooser", () => {
  it.each([
    ["student", "student", ["studio"]],
    ["creator", "individual", ["studio"]],
    ["organisation", "organisation", ["studio"]],
    ["journalist", "individual", ["media_network"]],
    ["sponsor", "sponsor", ["sponsor"]],
  ])("%s -> %s account with %j", async (kind, type, services) => {
    const { user, account } = await signUp(base({ kind }));
    const s = await loadScope(user.id);
    expect(s.memberships).toHaveLength(1);
    expect(s.memberships[0].type).toBe(type);
    expect([...s.memberships[0].services]).toEqual(services);
    expect(s.memberships[0].role).toBe("owner");
    expect(account.id).toBe(s.memberships[0].accountId);
    const c = await query("SELECT purpose FROM consents WHERE user_id=$1", [user.id]);
    expect(c.rows.map((r) => r.purpose)).toContain("service");
  });

  it("creates a media profile for journalists only", async () => {
    const j = await signUp(base({ kind: "journalist" }));
    const s = await signUp(base({ kind: "student" }));
    expect((await query("SELECT 1 FROM media_profiles WHERE user_id=$1", [j.user.id])).rowCount).toBe(1);
    expect((await query("SELECT 1 FROM media_profiles WHERE user_id=$1", [s.user.id])).rowCount).toBe(0);
  });

  it("rejects duplicate emails (case-insensitive), unknown kinds and short passwords", async () => {
    const email = em();
    await signUp(base({ email }));
    await expect(signUp(base({ email: email.toUpperCase() }))).rejects.toMatchObject({ status: 409 });
    await expect(signUp(base({ kind: "wizard" }))).rejects.toMatchObject({ status: 400 });
    await expect(signUp(base({ password: "short" }))).rejects.toMatchObject({ status: 400 });
  });
});

describe("password login and sessions", () => {
  it("logs in with the right password and resolves the session", async () => {
    const input = base();
    const { user } = await signUp(input);
    const token = await loginWithPassword(input.email, input.password);
    expect((await userFromSession(token)).id).toBe(user.id);
  });
  it("rejects wrong passwords and unknown emails with 401", async () => {
    const input = base();
    await signUp(input);
    await expect(loginWithPassword(input.email, "wrong password")).rejects.toMatchObject({ status: 401 });
    await expect(loginWithPassword("nobody@example.test", "whatever1")).rejects.toMatchObject({ status: 401 });
  });
  it("rejects expired sessions", async () => {
    const { user } = await signUp(base());
    const t = await createSession(user.id);
    await query("UPDATE sessions SET expires_at = now() - interval '1 minute' WHERE user_id=$1", [user.id]);
    expect(await userFromSession(t)).toBeNull();
  });
  it("does not store raw session tokens", async () => {
    const { user } = await signUp(base());
    const t = await createSession(user.id);
    expect((await query("SELECT 1 FROM sessions WHERE token_hash=$1", [t])).rowCount).toBe(0);
  });
});

describe("magic links", () => {
  it("work once, verify the email, and then die", async () => {
    const { user } = await signUp(base());
    const t = await issueToken(user.id, "magic");
    expect(await userFromSession(await loginWithMagicToken(t))).toMatchObject({ id: user.id });
    expect((await query("SELECT email_verified_at FROM users WHERE id=$1", [user.id])).rows[0].email_verified_at).not.toBeNull();
    await expect(loginWithMagicToken(t)).rejects.toMatchObject({ status: 401 });
  });
  it("expire", async () => {
    const { user } = await signUp(base());
    const t = await issueToken(user.id, "magic");
    await query("UPDATE login_tokens SET expires_at = now() - interval '1 second' WHERE user_id=$1", [user.id]);
    await expect(loginWithMagicToken(t)).rejects.toMatchObject({ status: 401 });
  });
  it("a reset token cannot be used as a magic link", async () => {
    const { user } = await signUp(base());
    const t = await issueToken(user.id, "reset");
    await expect(loginWithMagicToken(t)).rejects.toMatchObject({ status: 401 });
  });
});

describe("one-time codes", () => {
  it("work with the right code, once", async () => {
    const input = base();
    const { user } = await signUp(input);
    const code = await issueToken(user.id, "otp");
    expect(code).toMatch(/^\d{6}$/);
    expect(await userFromSession(await loginWithOtp(input.email, code))).toMatchObject({ id: user.id });
    await expect(loginWithOtp(input.email, code)).rejects.toMatchObject({ status: 401 });
  });
  it("lock after 5 wrong guesses, even for the right code", async () => {
    const input = base();
    const { user } = await signUp(input);
    const code = await issueToken(user.id, "otp");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await expect(loginWithOtp(input.email, wrong)).rejects.toMatchObject({ status: 401 });
    await expect(loginWithOtp(input.email, code)).rejects.toMatchObject({ status: 401 });
  });
  it("issuing a new code invalidates the old one", async () => {
    const input = base();
    const { user } = await signUp(input);
    const old = await issueToken(user.id, "otp");
    const fresh = await issueToken(user.id, "otp");
    if (old !== fresh) await expect(loginWithOtp(input.email, old)).rejects.toMatchObject({ status: 401 });
    await expect(loginWithOtp(input.email, fresh)).resolves.toBeTruthy();
  });
});

describe("password reset", () => {
  it("sets the new password, signs out other sessions, is single-use", async () => {
    const input = base();
    const { user } = await signUp(input);
    const oldSession = await loginWithPassword(input.email, input.password);
    const t = await issueToken(user.id, "reset");
    const fresh = await resetPassword(t, "brand new pass");
    expect(await userFromSession(oldSession)).toBeNull();
    expect(await userFromSession(fresh)).toMatchObject({ id: user.id });
    await expect(loginWithPassword(input.email, input.password)).rejects.toMatchObject({ status: 401 });
    await expect(loginWithPassword(input.email, "brand new pass")).resolves.toBeTruthy();
    await expect(resetPassword(t, "another pass1")).rejects.toMatchObject({ status: 401 });
  });
  it("findUserByEmail returns null for unknown users", async () => {
    expect(await findUserByEmail("ghost@example.test")).toBeNull();
  });
});
