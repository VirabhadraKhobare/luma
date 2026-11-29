import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getDb } from "./db";
import {
  accessToken,
  csrfHash,
  hashPassword,
  randomToken,
  refreshExpiry,
  tokenHash,
  verifyAccess,
  verifyPassword,
} from "./security";
import { config } from "./config";

type UserDoc = {
  id: string;
  email: string;
  displayName: string;
  role: "user" | "admin";
  status: string;
  passwordHash?: string | null;
  googleSubject?: string | null;
};
type GoogleProfile = {
  sub: string;
  email: string;
  name?: string;
  email_verified?: boolean;
};
type AuthContext = {
  userId: string;
  role: "user" | "admin";
  sessionId: string;
  csrf: string;
};

function publicUser(user: {
  id: string;
  email: string;
  username?: string;
  displayName: string;
  role: string;
}) {
  return {
    id: user.id,
    email: user.email,
    username: user.username || null,
    displayName: user.displayName,
    role: user.role,
  };
}

function cookies(request: IncomingMessage) {
  return Object.fromEntries(
    (request.headers.cookie || "")
      .split(";")
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf("=");
        return [
          part.slice(0, index).trim(),
          decodeURIComponent(part.slice(index + 1).trim()),
        ];
      }),
  );
}

// Cross-site auth (Vercel frontend -> Render API) requires the browser to
// accept and resend session cookies on cross-site XHR, which only works with
// `SameSite=None; Secure`. Derive that from how the request actually arrived
// (Render terminates TLS and forwards `x-forwarded-proto=https`), so it is
// correct on HTTPS deployments and stays lax for plain-HTTP local dev.
function requestIsHttps(request: IncomingMessage) {
  if ((request.socket as { encrypted?: boolean }).encrypted) return true;
  const proto = String(request.headers["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  return proto === "https";
}

function cookie(
  name: string,
  value: string,
  maxAge: number,
  httpOnly: boolean,
  secure: boolean,
) {
  const flags = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    `Max-Age=${maxAge}`,
    `SameSite=${secure ? "none" : config.cookieSameSite}`,
  ];
  if (secure) flags.push("Secure");
  if (httpOnly) flags.push("HttpOnly");
  return flags.join("; ");
}

function setAuthCookies(
  request: IncomingMessage,
  response: ServerResponse,
  refresh: string,
  csrf: string,
  access: string,
) {
  const secure = config.cookieSecure || requestIsHttps(request);
  response.setHeader("Set-Cookie", [
    cookie("luma_access", access, 900, true, secure),
    cookie("luma_refresh", refresh, 30 * 86400, true, secure),
    cookie("luma_csrf", csrf, 30 * 86400, false, secure),
  ]);
}

function clearAuthCookies(request: IncomingMessage, response: ServerResponse) {
  const secure = config.cookieSecure || requestIsHttps(request);
  response.setHeader("Set-Cookie", [
    cookie("luma_access", "", 0, true, secure),
    cookie("luma_refresh", "", 0, true, secure),
    cookie("luma_csrf", "", 0, false, secure),
  ]);
}

export async function register(
  email: string,
  password: string,
  username: string,
  displayName: string,
  request: IncomingMessage,
  response: ServerResponse,
) {
  const db = getDb();
  // Reject a taken username up front so the form can say which field is wrong.
  const usernameTaken = await db.users.findOne(
    { username: username },
    { collation: { locale: "en", strength: 2 } },
  );
  if (usernameTaken)
    throw new Error("That username is already taken. Please choose another.");
  const emailTaken = await db.users.findOne(
    { email: email.toLowerCase() },
    { collation: { locale: "en", strength: 2 } },
  );
  if (emailTaken)
    throw new Error("An account with that email already exists");
  const passwordHash = await hashPassword(password);
  const user: UserDoc = {
    id: randomUUID(),
    email: email.toLowerCase(),
    username,
    displayName: displayName || username,
    passwordHash,
    role: "user",
    status: "active",
    createdAt: new Date(),
    updatedAt: new Date(),
  } as UserDoc;
  try {
    await db.users.insertOne(user as unknown as Record<string, unknown>);
  } catch (error) {
    // Mongo duplicate key: a concurrent registration claimed the same field.
    if ((error as { code?: number }).code === 11000)
      throw new Error("An account with that email or username already exists");
    throw error;
  }
  await establishSession(user, request, response);
  return publicUser(user);
}

export async function login(
  email: string,
  password: string,
  request: IncomingMessage,
  response: ServerResponse,
) {
  const db = getDb();
  const user = (await db.users.findOne({
    email: email.toLowerCase(),
  })) as UserDoc | null;
  if (
    !user ||
    !user.passwordHash ||
    !(await verifyPassword(password, user.passwordHash)) ||
    user.status !== "active"
  )
    throw new Error("Invalid email or password");
  await establishSession(user, request, response);
  return publicUser(user);
}

export function googleAuthorizationUrl(state: string) {
  if (!config.googleClientId || !config.googleClientSecret)
    throw new Error(
      "Google sign-in is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.",
    );
  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: config.googleRedirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "online",
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export async function googleLogin(
  code: string,
  request: IncomingMessage,
  response: ServerResponse,
) {
  if (!config.googleClientId || !config.googleClientSecret)
    throw new Error(
      "Google sign-in is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.",
    );
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: config.googleRedirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenResponse.ok)
    throw new Error("Google authorization code exchange failed");
  const token = (await tokenResponse.json()) as { access_token?: string };
  if (!token.access_token)
    throw new Error("Google did not return an access token");
  const profileResponse = await fetch(
    "https://openidconnect.googleapis.com/v1/userinfo",
    { headers: { authorization: `Bearer ${token.access_token}` } },
  );
  if (!profileResponse.ok) throw new Error("Google profile lookup failed");
  const profile = (await profileResponse.json()) as GoogleProfile;
  if (!profile.sub || !profile.email || profile.email_verified !== true)
    throw new Error("Google did not provide a verified email address");
  const db = getDb();
  const existing = (await db.users.findOne({
    $or: [
      { googleSubject: profile.sub },
      { email: profile.email.toLowerCase() },
    ],
  })) as UserDoc | null;
  let user: UserDoc;
  if (existing) {
    await db.users.updateOne(
      { id: existing.id },
      {
        $set: {
          googleSubject: profile.sub,
          email: profile.email.toLowerCase(),
          displayName: profile.name || existing.displayName,
          updatedAt: new Date(),
        },
      },
    );
    user = {
      ...existing,
      email: profile.email.toLowerCase(),
      displayName: profile.name || existing.displayName,
      googleSubject: profile.sub,
    };
  } else {
    const document = {
      id: randomUUID(),
      email: profile.email.toLowerCase(),
      displayName: profile.name || profile.email.split("@")[0],
      passwordHash: null,
      googleSubject: profile.sub,
      role: "user" as const,
      status: "active",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await db.users.insertOne(document);
    user = document;
  }
  if (user.status !== "active") throw new Error("This account is not active");
  await establishSession(user, request, response);
  return publicUser(user);
}

async function establishSession(
  user: UserDoc,
  request: IncomingMessage,
  response: ServerResponse,
) {
  const db = getDb();
  const refresh = randomToken();
  const csrf = randomToken();
  await db.sessions.insertOne({
    id: randomUUID(),
    userId: user.id,
    refreshTokenHash: tokenHash(refresh),
    csrfTokenHash: csrfHash(csrf),
    expiresAt: refreshExpiry(),
    revokedAt: null,
    createdAt: new Date(),
  });
  setAuthCookies(
    request,
    response,
    refresh,
    csrf,
    await accessToken(user.id, user.role),
  );
}

export async function refresh(
  request: IncomingMessage,
  response: ServerResponse,
) {
  const db = getDb();
  const refreshToken = cookies(request).luma_refresh;
  if (!refreshToken) throw new Error("Refresh session is missing");
  const session = await db.sessions.findOne({
    refreshTokenHash: tokenHash(refreshToken),
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  });
  const user = session
    ? ((await db.users.findOne({ id: session.userId })) as UserDoc | null)
    : null;
  if (!user || user.status !== "active")
    throw new Error("Refresh session is invalid or expired");
  if (session)
    await db.sessions.updateOne(
      { _id: session._id },
      { $set: { revokedAt: new Date() } },
    );
  await establishSession(user, request, response);
  return publicUser(user);
}

export async function logout(
  request: IncomingMessage,
  response: ServerResponse,
) {
  const db = getDb();
  const refreshToken = cookies(request).luma_refresh;
  if (refreshToken)
    await db.sessions.updateMany(
      { refreshTokenHash: tokenHash(refreshToken) },
      { $set: { revokedAt: new Date() } },
    );
  clearAuthCookies(request, response);
}

export async function authenticate(
  request: IncomingMessage,
): Promise<AuthContext> {
  const db = getDb();
  const token = cookies(request).luma_access;
  if (!token) throw new Error("Authentication required");
  const access = await verifyAccess(token);
  const csrf = cookies(request).luma_csrf || "";
  if (
    request.method !== "GET" &&
    request.method !== "HEAD" &&
    request.method !== "OPTIONS"
  ) {
    const header = request.headers["x-csrf-token"];
    if (!csrf || header !== csrf) throw new Error("CSRF validation failed");
  }
  const session = await db.sessions.findOne(
    { userId: access.userId, revokedAt: null, expiresAt: { $gt: new Date() } },
    { sort: { createdAt: -1 } },
  );
  if (!session) throw new Error("Session is invalid or expired");
  return {
    userId: access.userId,
    role: access.role as "user" | "admin",
    sessionId: session.id,
    csrf,
  };
}

export function requireRole(context: AuthContext, role: "admin") {
  if (context.role !== role) throw new Error(`Role ${role} is required`);
}
