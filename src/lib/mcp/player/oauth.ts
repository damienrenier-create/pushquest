// src/lib/mcp/player/oauth.ts
//
// 🔌 CONNECTEUR CLAUDE DES JOUEURS — chaque joueur branche PushQuest sur SON Claude et encode ses séries en parlant
// (Sartay, 29/11/2026 : « je voudrais pouvoir encoder mes reps via claude sur pushquest »). Même mécanique que le
// connecteur du créateur (../oauth.ts : tout est SIGNÉ, aucune table, aucune migration), avec trois différences :
//   - la clé dérive de NEXTAUTH_SECRET seul (pas besoin du mot de passe du connecteur) ;
//   - la page d'autorisation demande le PSEUDO + le CODE du joueur, vérifiés contre le code enregistré à l'inscription
//     (la connexion du jeu, elle, ne vérifie aucun code : une session ne prouverait pas qui on est) ;
//   - le jeton porte l'identifiant du joueur (`sub`) et une empreinte de son code (`pv`) : les outils n'agissent QUE
//     sur ce joueur, et changer son code révoque ses jetons.
//
// Module PUR (crypto Node seulement) : testé dans oauth.test.ts.

import { createHmac, timingSafeEqual } from "node:crypto"
import { compareSync } from "bcryptjs"
import { CODE_TTL_MS, ACCESS_TTL_MS, REFRESH_TTL_MS, pkceMatches, sha256b64url, sign, verify, type AuthQuery, type TokenPair } from "../oauth"

/** Changer cette valeur (puis déployer) révoque tous les jetons des joueurs. */
const KEY_VERSION = "pushquest-mcp-player-v1"
/** Le secret de secours de lib/auth.ts est public (dans le dépôt) : on refuse de signer avec. */
const PUBLIC_FALLBACK_SECRET = "super-secret-pompes-app-key-for-dev"

export function derivePlayerKey(authSecret: string | undefined): Buffer | null {
    if (!authSecret || authSecret === PUBLIC_FALLBACK_SECRET) return null
    return createHmac("sha256", authSecret).update(KEY_VERSION).digest()
}

/** Empreinte du code enregistré : entre dans les jetons pour qu'un changement de code les révoque. */
export const codeFingerprint = (key: Buffer, storedCode: string) => createHmac("sha256", key).update(`pv|${storedCode}`).digest("base64url").slice(0, 16)

/** Le code tapé correspond-il au code enregistré ? (en clair depuis l'inscription ; hachés bcrypt tolérés). */
export function codeMatches(given: unknown, stored: unknown): boolean {
    if (typeof given !== "string" || typeof stored !== "string" || !given || !stored || given.length > 200) return false
    if (/^\$2[aby]\$\d{2}\$/.test(stored)) {
        try { return compareSync(given, stored) } catch { return false }
    }
    const a = Buffer.from(sha256b64url(given)), b = Buffer.from(sha256b64url(stored))
    return timingSafeEqual(a, b)
}

export type PlayerClaims = { c: string; aud: string; sub: string; pv: string }

export function issuePlayerCode(key: Buffer, q: AuthQuery, aud: string, userId: string, pv: string, now = Date.now()): string {
    return sign(key, "code", { c: sha256b64url(q.client_id), r: q.redirect_uri, ch: q.code_challenge, aud, sub: userId, pv }, CODE_TTL_MS, now)
}

export function issuePlayerTokens(key: Buffer, clientId: string, aud: string, userId: string, pv: string, now = Date.now()): TokenPair {
    const c = sha256b64url(clientId)
    return {
        access_token: sign(key, "access", { c, aud, sub: userId, pv }, ACCESS_TTL_MS, now),
        token_type: "Bearer",
        expires_in: ACCESS_TTL_MS / 1000,
        refresh_token: sign(key, "refresh", { c, aud, sub: userId, pv }, REFRESH_TTL_MS, now),
    }
}

/**
 * Guichet des jetons. Rend le joueur visé : la route vérifie en base qu'il existe toujours et que son code n'a pas
 * changé (`pv`) AVANT de délivrer les jetons (via `issue`).
 */
export function checkPlayerGrant(key: Buffer, b: Record<string, string>, aud: string, now = Date.now()): { ok: true; sub: string; pv: string } | { ok: false; error: string } {
    if (!b.client_id || !verify(key, "client", b.client_id, now)) return { ok: false, error: "invalid_grant" }
    if (b.grant_type === "authorization_code") {
        const code = verify<{ c: string; r: string; ch: string; aud: string; sub: string; pv: string }>(key, "code", b.code, now)
        if (!code || code.c !== sha256b64url(b.client_id) || code.r !== b.redirect_uri || code.aud !== aud) return { ok: false, error: "invalid_grant" }
        if (!pkceMatches(b.code_verifier, code.ch) || typeof code.sub !== "string" || typeof code.pv !== "string") return { ok: false, error: "invalid_grant" }
        return { ok: true, sub: code.sub, pv: code.pv }
    }
    if (b.grant_type === "refresh_token") {
        const t = verify<PlayerClaims>(key, "refresh", b.refresh_token, now)
        if (!t || t.aud !== aud || t.c !== sha256b64url(b.client_id) || typeof t.sub !== "string" || typeof t.pv !== "string") return { ok: false, error: "invalid_grant" }
        return { ok: true, sub: t.sub, pv: t.pv }
    }
    return { ok: false, error: "unsupported_grant_type" }
}

/** Jeton d'accès d'un joueur pour CE serveur : rend son identifiant et l'empreinte de code (à revérifier en base). */
export function playerFromAuthorization(key: Buffer, authorization: string | null, aud: string, now = Date.now()): { sub: string; pv: string } | null {
    const token = (authorization ?? "").match(/^Bearer\s+(.+)$/i)?.[1]?.trim()
    const t = verify<PlayerClaims>(key, "access", token, now)
    if (!t || t.aud !== aud || typeof t.sub !== "string" || !t.sub || t.sub === "creator" || typeof t.pv !== "string") return null
    return { sub: t.sub, pv: t.pv }
}
