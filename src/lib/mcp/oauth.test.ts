import { describe, it, expect } from "vitest"
import { createHash, randomBytes } from "node:crypto"
import {
    deriveKey, sign, verify, hashPassword, passwordMatches, validRedirect, pkceMatches, registerClient, checkAuthRequest,
    issueCode, exchangeToken, accessAllowed, ACCESS_TTL_MS, CODE_TTL_MS, REFRESH_TTL_MS,
} from "./oauth"

// 🔌 Connecteur Claude (Sartay, 27/11/2026 : « fais un connecteur pour pushquest ! ») — connexion OAuth sans table.
const KEY = deriveKey("secret-nextauth", hashPassword("bon-mot-de-passe", "sel"))!
const AUD = "https://pushquest.vercel.app/api/mcp"
const T0 = 1_800_000_000_000
const verifier = randomBytes(32).toString("base64url")
const challenge = createHash("sha256").update(verifier).digest("base64url")
const CLAUDE = "https://claude.ai/api/mcp/auth_callback"

function authorized() {
    const reg = registerClient(KEY, { redirect_uris: [CLAUDE], client_name: "Claude" })
    if (!reg.ok) throw new Error("inscription refusée")
    const q = { client_id: reg.clientId, redirect_uri: CLAUDE, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", state: "xyz" }
    return { clientId: reg.clientId, q }
}

describe("signatures", () => {
    it("un jeton se relit, mais pas sous un autre usage, ni modifié, ni avec une autre clé", () => {
        const t = sign(KEY, "access", { sub: "creator" }, ACCESS_TTL_MS, T0)
        expect(verify(KEY, "access", t, T0 + 1)?.sub).toBe("creator")
        expect(verify(KEY, "refresh", t, T0 + 1)).toBeNull()
        const [body, sig] = t.split(".")
        const tampered = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), sub: "x" })).toString("base64url")
        expect(verify(KEY, "access", `${tampered}.${sig}`, T0 + 1)).toBeNull()
        expect(verify(deriveKey("secret-nextauth", hashPassword("autre", "sel"))!, "access", t, T0 + 1)).toBeNull()
        expect(verify(KEY, "access", "n'importe quoi", T0)).toBeNull()
    })
    it("⚠️ changer le mot de passe du connecteur révoque tous les jetons", () => {
        const t = sign(KEY, "refresh", { sub: "creator" }, REFRESH_TTL_MS, T0)
        expect(verify(deriveKey("secret-nextauth", hashPassword("bon-mot-de-passe", "autre-sel"))!, "refresh", t, T0)).toBeNull()
    })
    it("expiré = refusé", () => {
        const t = sign(KEY, "access", {}, ACCESS_TTL_MS, T0)
        expect(verify(KEY, "access", t, T0 + ACCESS_TTL_MS)).toBeNull()
    })
    it("sans NEXTAUTH_SECRET ou sans empreinte : pas de clé, le connecteur refuse tout", () => {
        expect(deriveKey(undefined, "x")).toBeNull()
        expect(deriveKey("x", undefined)).toBeNull()
    })
})

describe("mot de passe du connecteur", () => {
    it("bon mot de passe accepté, le reste refusé", () => {
        const h = hashPassword("Spaghetti-2026!")
        expect(passwordMatches("Spaghetti-2026!", h)).toBe(true)
        expect(passwordMatches("spaghetti-2026!", h)).toBe(false)
        expect(passwordMatches("", h)).toBe(false)
        expect(passwordMatches("Spaghetti-2026!", undefined)).toBe(false)
        expect(passwordMatches("Spaghetti-2026!", "md5:abc")).toBe(false)
    })
})

describe("règles OAuth", () => {
    it("adresses de retour : https, ou http vers la machine elle-même", () => {
        expect(validRedirect(CLAUDE)).toBe(true)
        expect(validRedirect("http://localhost:6274/cb")).toBe(true)
        expect(validRedirect("http://evil.example/cb")).toBe(false)
        expect(validRedirect("javascript:alert(1)")).toBe(false)
        expect(validRedirect("https://claude.ai/cb#frag")).toBe(false)
    })
    it("PKCE S256", () => {
        expect(pkceMatches(verifier, challenge)).toBe(true)
        expect(pkceMatches(verifier + "x", challenge)).toBe(false)
        expect(pkceMatches("court", challenge)).toBe(false)
    })
    it("demande d'autorisation : appli connue, même adresse de retour, PKCE obligatoire", () => {
        const { q } = authorized()
        expect(checkAuthRequest(KEY, q).ok).toBe(true)
        expect(checkAuthRequest(KEY, { ...q, redirect_uri: "https://evil.example/cb" }).ok).toBe(false)
        expect(checkAuthRequest(KEY, { ...q, code_challenge_method: "plain" }).ok).toBe(false)
        expect(checkAuthRequest(KEY, { ...q, client_id: "faux" }).ok).toBe(false)
    })
    it("inscription refusée sans adresse de retour valable", () => {
        expect(registerClient(KEY, { redirect_uris: ["http://evil.example/cb"] }).ok).toBe(false)
        expect(registerClient(KEY, {}).ok).toBe(false)
    })
})

describe("parcours complet", () => {
    it("code + PKCE → jetons → l'accès marche ; renouvellement → nouveaux jetons", () => {
        const { clientId, q } = authorized()
        const code = issueCode(KEY, q, AUD, T0)
        const r = exchangeToken(KEY, { grant_type: "authorization_code", code, client_id: clientId, redirect_uri: CLAUDE, code_verifier: verifier }, AUD, T0 + 1000)
        expect(r.ok).toBe(true)
        if (!r.ok) return
        expect(accessAllowed(KEY, `Bearer ${r.tokens.access_token}`, AUD, T0 + 2000)).toBe(true)
        expect(accessAllowed(KEY, `Bearer ${r.tokens.refresh_token}`, AUD, T0 + 2000)).toBe(false) // un jeton de renouvellement n'ouvre pas l'API
        expect(accessAllowed(KEY, `Bearer ${r.tokens.access_token}`, "https://autre.example/api/mcp", T0 + 2000)).toBe(false)
        const later = T0 + 3 * ACCESS_TTL_MS
        expect(accessAllowed(KEY, `Bearer ${r.tokens.access_token}`, AUD, later)).toBe(false)
        const again = exchangeToken(KEY, { grant_type: "refresh_token", refresh_token: r.tokens.refresh_token, client_id: clientId }, AUD, later)
        expect(again.ok).toBe(true)
        if (again.ok) expect(accessAllowed(KEY, `Bearer ${again.tokens.access_token}`, AUD, later)).toBe(true)
    })
    it("⚠️ code refusé : mauvais vérificateur, autre appli, autre adresse, ou trop tard", () => {
        const { clientId, q } = authorized()
        const other = registerClient(KEY, { redirect_uris: [CLAUDE] })
        const code = issueCode(KEY, q, AUD, T0)
        const base = { grant_type: "authorization_code", code, client_id: clientId, redirect_uri: CLAUDE, code_verifier: verifier }
        expect(exchangeToken(KEY, { ...base, code_verifier: randomBytes(32).toString("base64url") }, AUD, T0).ok).toBe(false)
        expect(exchangeToken(KEY, { ...base, client_id: other.ok ? other.clientId : "" }, AUD, T0).ok).toBe(false)
        expect(exchangeToken(KEY, { ...base, redirect_uri: "https://claude.ai/autre" }, AUD, T0).ok).toBe(false)
        expect(exchangeToken(KEY, base, AUD, T0 + CODE_TTL_MS).ok).toBe(false)
        expect(exchangeToken(KEY, { ...base, grant_type: "password" }, AUD, T0).ok).toBe(false)
    })
})
