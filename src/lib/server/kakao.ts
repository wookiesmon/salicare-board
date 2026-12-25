import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { admin, env } from "./slack";

// KakaoTalk "send to me" (나에게 보내기): https://developers.kakao.com/docs/latest/ko/kakaotalk-message/rest-api
// Set in Vercel: KAKAO_REST_API_KEY, and KAKAO_CLIENT_SECRET if Client Secret is turned on in the Kakao app.
export const kakaoEnv = {
  restApiKey: process.env.KAKAO_REST_API_KEY ?? "",
  clientSecret: process.env.KAKAO_CLIENT_SECRET ?? "",
  stateSecret: process.env.KAKAO_STATE_SECRET || process.env.CRON_SECRET || "",
  redirectUri: `${env.appUrl}/api/kakao/callback`,
};

// Overridable only so the flow can be tested against a local stand-in.
const KAUTH = process.env.KAKAO_AUTH_URL ?? "https://kauth.kakao.com";
const KAPI = process.env.KAKAO_API_URL ?? "https://kapi.kakao.com";

export function kakaoConfigured() {
  return !!kakaoEnv.restApiKey && !!kakaoEnv.stateSecret && !!env.serviceRoleKey;
}

// The OAuth "state" ties the Kakao login back to the signed-in app user, and expires after 15 minutes.
export function signState(userId: string, workspaceId: string): string {
  const body = Buffer.from(JSON.stringify({ u: userId, w: workspaceId, t: Date.now() })).toString("base64url");
  const mac = createHmac("sha256", kakaoEnv.stateSecret).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function verifyState(state: string | null): { userId: string; workspaceId: string } | null {
  if (!state || !kakaoEnv.stateSecret) return null;
  const [body, mac] = state.split(".");
  if (!body || !mac) return null;
  const expected = createHmac("sha256", kakaoEnv.stateSecret).update(body).digest("base64url");
  const a = Buffer.from(expected);
  const b = Buffer.from(mac);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const { u, w, t } = JSON.parse(Buffer.from(body, "base64url").toString()) as { u: string; w: string; t: number };
  if (Date.now() - t > 15 * 60 * 1000) return null;
  return { userId: u, workspaceId: w };
}

export function authorizeUrl(state: string): string {
  const q = new URLSearchParams({
    client_id: kakaoEnv.restApiKey,
    redirect_uri: kakaoEnv.redirectUri,
    response_type: "code",
    scope: "talk_message",
    state,
  });
  return `${KAUTH}/oauth/authorize?${q}`;
}

type TokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  error?: string;
  error_description?: string;
};

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const body = new URLSearchParams({ client_id: kakaoEnv.restApiKey, ...params });
  if (kakaoEnv.clientSecret) body.set("client_secret", kakaoEnv.clientSecret);
  const res = await fetch(`${KAUTH}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
    body,
  });
  const json = (await res.json()) as TokenResponse;
  if (!res.ok || json.error) throw new Error(json.error_description || json.error || `Kakao token error ${res.status}`);
  return json;
}

export async function exchangeCode(code: string) {
  return tokenRequest({ grant_type: "authorization_code", redirect_uri: kakaoEnv.redirectUri, code });
}

const inSeconds = (s: number) => new Date(Date.now() + s * 1000).toISOString();

/** Saves a fresh login for this user (replacing any earlier one). */
export async function saveTokens(userId: string, workspaceId: string, t: TokenResponse) {
  const { error } = await admin().from("kakao_tokens").upsert({
    user_id: userId,
    workspace_id: workspaceId,
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? "",
    access_expires_at: inSeconds(t.expires_in),
    refresh_expires_at: t.refresh_token_expires_in ? inSeconds(t.refresh_token_expires_in) : null,
    last_error: null,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
}

type Row = { user_id: string; access_token: string; refresh_token: string; access_expires_at: string };

/**
 * Returns a usable access token, renewing it when it expires within 10 minutes.
 * Kakao sends a new refresh token only when the old one is close to expiring; it must be saved.
 */
export async function freshAccessToken(row: Row): Promise<string> {
  if (new Date(row.access_expires_at).getTime() - Date.now() > 10 * 60 * 1000) return row.access_token;
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: row.refresh_token });
  const patch: Record<string, string | null> = {
    access_token: t.access_token,
    access_expires_at: inSeconds(t.expires_in),
    updated_at: new Date().toISOString(),
  };
  if (t.refresh_token) {
    patch.refresh_token = t.refresh_token;
    patch.refresh_expires_at = t.refresh_token_expires_in ? inSeconds(t.refresh_token_expires_in) : null;
  }
  await admin().from("kakao_tokens").update(patch).eq("user_id", row.user_id);
  return t.access_token;
}

/** Sends a text message to the user's own KakaoTalk ("나와의 채팅"). Kakao allows 200 characters. */
export async function sendToMe(accessToken: string, text: string, buttonTitle = "보드 열기") {
  const template = {
    object_type: "text",
    text: text.length > 200 ? text.slice(0, 197) + "…" : text,
    link: { web_url: env.appUrl, mobile_web_url: env.appUrl },
    button_title: buttonTitle,
  };
  const res = await fetch(`${KAPI}/v2/api/talk/memo/default/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
    body: new URLSearchParams({ template_object: JSON.stringify(template) }),
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { msg?: string; code?: number };
    throw new Error(j.msg ? `${j.msg} (${j.code})` : `Kakao send error ${res.status}`);
  }
}

/** Renews if needed, sends, and records the outcome on the row. */
export async function sendForRow(row: Row, text: string): Promise<{ ok: boolean; error?: string }> {
  const db = admin();
  try {
    const token = await freshAccessToken(row);
    await sendToMe(token, text);
    await db.from("kakao_tokens").update({ last_sent_at: new Date().toISOString(), last_error: null }).eq("user_id", row.user_id);
    return { ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await db.from("kakao_tokens").update({ last_error: error }).eq("user_id", row.user_id);
    return { ok: false, error };
  }
}

/** Verifies the app login sent from the browser and returns the user id, or null. */
export async function userFromRequest(req: Request): Promise<{ id: string; email?: string } | null> {
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token || !env.serviceRoleKey) return null;
  const { data } = await admin().auth.getUser(token);
  return data.user ? { id: data.user.id, email: data.user.email ?? undefined } : null;
}
