// src/lib/mcp/oauth.ts
//
// 🔌 CONNECTEUR CLAUDE — la connexion OAuth 2.1 du serveur MCP de PushQuest (Sartay, 27/11/2026 : « fais un connecteur
// pour pushquest ! »). Même déroulé que le connecteur de La Marmite (inscription automatique de l'appli, page
// d'autorisation, code + PKCE, jeton d'accès + jeton de renouvellement), mais SANS TABLE : tout ce que le serveur
// délivre (identifiant d'appli, code, jetons) est SIGNÉ (HMAC-SHA256) et se vérifie sans base. Aucune migration.
//
// ⚠️ La connexion du jeu ne vérifie AUCUN mot de passe (« par design », cf. lib/auth.ts) : une session PushQuest ne
// prouve donc pas qu'on est le créateur. La page d'autorisation demande un MOT DE PASSE DU CONNECTEUR, dont seule
// l'empreinte vit sur Vercel (MCP_PASSWORD_HASH). La clé de signature dérive de NEXTAUTH_SECRET ET de cette empreinte :
// changer le mot de passe révoque d'un coup tous les jetons déjà délivrés.
//
// Module PUR (crypto Node seulement) : testé dans oauth.test.ts.

import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto"

export type TokenKind = "client" | "code" | "access" | "refresh"

export const ACCESS_TTL_MS = 60 * 60_000 // 1 h
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60_000 // 30 jours : se reconnecter une fois par mois au plus
export const CODE_TTL_MS = 5 * 60_000 // le code d'autorisation ne vit que 5 min
/** Changer cette valeur (puis déployer) révoque aussi tous les jetons, sans toucher au mot de passe. */
const KEY_VERSION = "pushquest-mcp-v1"

export const sha256b64url = (s: string) => createHash("sha256").update(s).digest("base64url")

/** Clé de signature : null tant que le connecteur n'est pas configuré (il refuse alors tout). */
export function deriveKey(authSecret: string | undefined, passwordHash: string | undefined): Buffer | null {
    if (!authSecret || !passwordHash) return null
    return createHmac("sha256", authSecret).update(`${KEY_VERSION}|${passwordHash}`).digest()
}

const mac = (key: Buffer, kind: TokenKind, body: string) => createHmac("sha256", key).update(`${kind}.${body}`).digest()

/** Signe `data` pour un usage précis (`kind`) ; `ttlMs` null = sans expiration (identifiant d'appli). */
export function sign(key: Buffer, kind: TokenKind, data: Record<string, unknown>, ttlMs: number | null, now = Date.now()): string {
    const payload = { ...data, k: kind, iat: now, ...(ttlMs != null ? { exp: now + ttlMs } : {}), n: randomBytes(9).toString("base64url") }
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
    return `${body}.${mac(key, kind, body).toString("base64url")}`
}

export type Signed<T> = T & { k: TokenKind; iat: number; exp?: number }

/** Relit un jeton signé : null s'il est faux, d'un autre usage (un code n'est pas un jeton d'accès) ou expiré. */
export function verify<T extends Record<string, unknown>>(key: Buffer, kind: TokenKind, token: unknown, now = Date.now()): Signed<T> | null {
    if (typeof token !== "string" || token.length > 8192) return null
    const parts = token.split(".")
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null
    const [body, sig] = parts
    const given = Buffer.from(sig, "base64url")
    const expected = mac(key, kind, body)
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
    let p: unknown
    try { p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) } catch { return null }
    if (!p || typeof p !== "object") return null
    const s = p as Signed<T>
    if (s.k !== kind) return null
    if (typeof s.exp === "number" && s.exp <= now) return null
    return s
}

// ── Mot de passe du connecteur ──────────────────────────────────────────────────────────────────────────────────────

/** Empreinte à poser dans MCP_PASSWORD_HASH (scrypt + sel). Jamais le mot de passe lui-même. */
export function hashPassword(plain: string, salt = randomBytes(16).toString("hex")): string {
    return `scrypt:${salt}:${scryptSync(plain, salt, 32).toString("hex")}`
}

export function passwordMatches(given: unknown, stored: string | undefined): boolean {
    if (typeof given !== "string" || !given || given.length > 200 || !stored) return false
    const [scheme, salt, hex] = stored.split(":")
    if (scheme !== "scrypt" || !salt || !hex) return false
    const want = Buffer.from(hex, "hex")
    const got = scryptSync(given, salt, want.length)
    return want.length > 0 && timingSafeEqual(got, want)
}

// ── Règles OAuth ────────────────────────────────────────────────────────────────────────────────────────────────────

/** https partout ; http seulement vers la machine elle-même (les applis de bureau écoutent sur localhost). */
export function validRedirect(u: unknown): boolean {
    if (typeof u !== "string" || u.length > 500) return false
    try {
        const url = new URL(u)
        if (url.hash) return false
        return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    } catch {
        return false
    }
}

/** PKCE S256 : le vérificateur (43 à 128 caractères, RFC 7636) haché doit redonner le défi reçu à l'autorisation. */
export function pkceMatches(verifier: unknown, challenge: unknown): boolean {
    if (typeof verifier !== "string" || typeof challenge !== "string") return false
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false
    const a = Buffer.from(sha256b64url(verifier)), b = Buffer.from(challenge)
    return a.length === b.length && timingSafeEqual(a, b)
}

export type ClientInfo = { name: string; r: string[] }

/** Inscription automatique d'une appli (RFC 7591) : l'identifiant renvoyé EST la fiche signée de l'appli. */
export function registerClient(key: Buffer, body: unknown): { ok: true; clientId: string; client: ClientInfo } | { ok: false; error: string } {
    const b = (body && typeof body === "object" ? body : {}) as { redirect_uris?: unknown; client_name?: unknown }
    const uris = b.redirect_uris
    if (!Array.isArray(uris) || !uris.length || uris.length > 5 || !uris.every(validRedirect)) return { ok: false, error: "invalid_redirect_uri" }
    const client: ClientInfo = { name: String(b.client_name ?? "Une application").slice(0, 80), r: uris as string[] }
    return { ok: true, clientId: sign(key, "client", client, null), client }
}

export type AuthQuery = Record<string, string>

/** Contrôle une demande d'autorisation. L'erreur s'AFFICHE, on ne redirige jamais vers une adresse non vérifiée. */
export function checkAuthRequest(key: Buffer, q: AuthQuery): { ok: true; client: ClientInfo } | { ok: false; error: string } {
    const client = verify<ClientInfo>(key, "client", q.client_id)
    if (!client) return { ok: false, error: "Application inconnue (identifiant invalide)." }
    if (!client.r.includes(q.redirect_uri)) return { ok: false, error: "Adresse de retour non autorisée pour cette application." }
    if (q.response_type !== "code" || q.code_challenge_method !== "S256" || !q.code_challenge) {
        return { ok: false, error: "Demande invalide (code + PKCE S256 requis)." }
    }
    return { ok: true, client: { name: client.name, r: client.r } }
}

/** Le code remis à l'appli après « Autoriser » : lié à l'appli, à l'adresse de retour et au défi PKCE. */
export function issueCode(key: Buffer, q: AuthQuery, aud: string, now = Date.now()): string {
    return sign(key, "code", { c: sha256b64url(q.client_id), r: q.redirect_uri, ch: q.code_challenge, aud }, CODE_TTL_MS, now)
}

export type TokenPair = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string }

export function issueTokens(key: Buffer, clientId: string, aud: string, now = Date.now()): TokenPair {
    const c = sha256b64url(clientId)
    return {
        access_token: sign(key, "access", { c, aud, sub: "creator" }, ACCESS_TTL_MS, now),
        token_type: "Bearer",
        expires_in: ACCESS_TTL_MS / 1000,
        refresh_token: sign(key, "refresh", { c, aud, sub: "creator" }, REFRESH_TTL_MS, now),
    }
}

/** Échange au guichet des jetons (code + PKCE, ou jeton de renouvellement). */
export function exchangeToken(key: Buffer, b: Record<string, string>, aud: string, now = Date.now()): { ok: true; tokens: TokenPair } | { ok: false; error: string } {
    if (b.grant_type === "authorization_code") {
        const code = verify<{ c: string; r: string; ch: string; aud: string }>(key, "code", b.code, now)
        if (!code || !b.client_id || !verify(key, "client", b.client_id)) return { ok: false, error: "invalid_grant" }
        if (code.c !== sha256b64url(b.client_id) || code.r !== b.redirect_uri || code.aud !== aud) return { ok: false, error: "invalid_grant" }
        if (!pkceMatches(b.code_verifier, code.ch)) return { ok: false, error: "invalid_grant" }
        return { ok: true, tokens: issueTokens(key, b.client_id, aud, now) }
    }
    if (b.grant_type === "refresh_token") {
        const t = verify<{ c: string; aud: string }>(key, "refresh", b.refresh_token, now)
        if (!t || t.aud !== aud) return { ok: false, error: "invalid_grant" }
        if (!b.client_id || !verify(key, "client", b.client_id) || t.c !== sha256b64url(b.client_id)) return { ok: false, error: "invalid_grant" }
        return { ok: true, tokens: issueTokens(key, b.client_id, aud, now) }
    }
    return { ok: false, error: "unsupported_grant_type" }
}

/** Jeton d'accès valide pour CE serveur ? (l'en-tête `Authorization: Bearer …`). */
export function accessAllowed(key: Buffer, authorization: string | null, aud: string, now = Date.now()): boolean {
    const token = (authorization ?? "").match(/^Bearer\s+(.+)$/i)?.[1]?.trim()
    const t = verify<{ aud: string; sub: string }>(key, "access", token, now)
    return !!t && t.aud === aud && t.sub === "creator"
}
