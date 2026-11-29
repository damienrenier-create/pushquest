import { describe, it, expect } from "vitest"
import { createHash } from "node:crypto"
import { hashSync } from "bcryptjs"
import { registerClient, issueTokens, deriveKey, hashPassword } from "../oauth"
import { checkPlayerGrant, codeFingerprint, codeMatches, derivePlayerKey, issuePlayerCode, issuePlayerTokens, playerFromAuthorization } from "./oauth"

// 🔌 Connecteur des joueurs — la connexion OAuth, sans base.
const KEY = derivePlayerKey("secret-de-prod")!
const AUD = "https://pushquest.vercel.app/api/mcp/joueur"
const REDIRECT = "https://claude.ai/api/mcp/auth_callback"
const VERIFIER = "v".repeat(50)
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url")
const client = (registerClient(KEY, { redirect_uris: [REDIRECT], client_name: "Claude" }) as { clientId: string }).clientId
const q = { client_id: client, redirect_uri: REDIRECT, response_type: "code", code_challenge: CHALLENGE, code_challenge_method: "S256" }

describe("clé", () => {
    it("refuse sans secret ou avec le secret public de secours", () => {
        expect(derivePlayerKey(undefined)).toBeNull()
        expect(derivePlayerKey("super-secret-pompes-app-key-for-dev")).toBeNull()
    })
})

describe("code PushQuest", () => {
    it("code en clair : exact seulement", () => {
        expect(codeMatches("1234", "1234")).toBe(true)
        expect(codeMatches("1235", "1234")).toBe(false)
        expect(codeMatches("", "1234")).toBe(false)
        expect(codeMatches("1234", null)).toBe(false)
    })
    it("code haché bcrypt (anciens comptes)", () => {
        const h = hashSync("abc", 4)
        expect(codeMatches("abc", h)).toBe(true)
        expect(codeMatches("abd", h)).toBe(false)
    })
    it("l'empreinte change quand le code change", () => {
        expect(codeFingerprint(KEY, "1234")).not.toBe(codeFingerprint(KEY, "1235"))
    })
})

describe("échange et jetons", () => {
    const code = issuePlayerCode(KEY, q, AUD, "u1", "pv1")
    const body = { grant_type: "authorization_code", code, client_id: client, redirect_uri: REDIRECT, code_verifier: VERIFIER }
    it("code + PKCE → le bon joueur", () => {
        expect(checkPlayerGrant(KEY, body, AUD)).toEqual({ ok: true, sub: "u1", pv: "pv1" })
    })
    it("mauvais vérificateur, mauvaise adresse, autre serveur : refusé", () => {
        expect(checkPlayerGrant(KEY, { ...body, code_verifier: "w".repeat(50) }, AUD).ok).toBe(false)
        expect(checkPlayerGrant(KEY, { ...body, redirect_uri: "https://evil.example/cb" }, AUD).ok).toBe(false)
        expect(checkPlayerGrant(KEY, body, "https://pushquest.vercel.app/api/mcp").ok).toBe(false)
    })
    it("code expiré : refusé", () => {
        const old = issuePlayerCode(KEY, q, AUD, "u1", "pv1", Date.now() - 10 * 60_000)
        expect(checkPlayerGrant(KEY, { ...body, code: old }, AUD).ok).toBe(false)
    })
    it("jeton d'accès → joueur ; un jeton de renouvellement ou du créateur ne passe pas", () => {
        const t = issuePlayerTokens(KEY, client, AUD, "u1", "pv1")
        expect(playerFromAuthorization(KEY, `Bearer ${t.access_token}`, AUD)).toEqual({ sub: "u1", pv: "pv1" })
        expect(playerFromAuthorization(KEY, `Bearer ${t.refresh_token}`, AUD)).toBeNull()
        expect(playerFromAuthorization(KEY, `Bearer ${t.access_token}`, "https://autre/api/mcp/joueur")).toBeNull()
        const creatorKey = deriveKey("secret-de-prod", hashPassword("p", "sel"))!
        const creator = issueTokens(creatorKey, client, AUD).access_token
        expect(playerFromAuthorization(KEY, `Bearer ${creator}`, AUD)).toBeNull()
    })
    it("renouvellement → même joueur", () => {
        const t = issuePlayerTokens(KEY, client, AUD, "u1", "pv1")
        expect(checkPlayerGrant(KEY, { grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: client }, AUD)).toEqual({ ok: true, sub: "u1", pv: "pv1" })
        expect(checkPlayerGrant(KEY, { grant_type: "refresh_token", refresh_token: t.access_token, client_id: client }, AUD).ok).toBe(false)
    })
})
