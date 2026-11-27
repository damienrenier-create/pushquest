import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { handleMcp, type ToolLike } from "./server"
import { deriveKey, hashPassword, issueTokens } from "./oauth"

// 🔌 Connecteur Claude — le protocole MCP de bout en bout, avec de faux outils (aucune base).
const KEY = deriveKey("s", hashPassword("p", "sel"))!
const ORIGIN = "https://pushquest.vercel.app"
const tools: ToolLike[] = [
    { name: "echo", description: "renvoie", inputSchema: { type: "object" }, run: async (a) => ({ recu: a }) },
    { name: "boom", description: "échoue", inputSchema: { type: "object" }, run: async () => { throw new Error("Aucun joueur « X ».") } },
]
const token = issueTokens(KEY, "client", `${ORIGIN}/api/mcp`).access_token
const call = (body: unknown, auth: string | null = `Bearer ${token}`) =>
    handleMcp(new Request(`${ORIGIN}/api/mcp`, { method: "POST", headers: { "Content-Type": "application/json", ...(auth ? { Authorization: auth } : {}) }, body: JSON.stringify(body) }), tools, KEY)

describe("serveur MCP", () => {
    it("sans jeton : 401 + l'adresse où se connecter", async () => {
        const r = await call({ jsonrpc: "2.0", id: 1, method: "tools/list" }, null)
        expect(r.status).toBe(401)
        expect(r.headers.get("WWW-Authenticate")).toContain(`${ORIGIN}/.well-known/oauth-protected-resource/api/mcp`)
    })
    it("sans configuration : 503, jamais ouvert", async () => {
        const r = await handleMcp(new Request(`${ORIGIN}/api/mcp`, { method: "POST", body: "{}" }), tools, null)
        expect(r.status).toBe(503)
    })
    it("initialize, tools/list (sans le code des outils), tools/call", async () => {
        const init = await (await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })).json()
        expect(init.result.serverInfo.name).toBe("pushquest")
        expect(init.result.protocolVersion).toBe("2025-06-18")
        const list = await (await call({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json()
        expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual(["echo", "boom"])
        expect(list.result.tools[0].run).toBeUndefined()
        const echo = await (await call({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "echo", arguments: { a: 1 } } })).json()
        expect(JSON.parse(echo.result.content[0].text)).toEqual({ recu: { a: 1 } })
    })
    it("erreur d'un outil = résultat isError (le modèle peut corriger), outil inconnu = erreur JSON-RPC", async () => {
        const boom = await (await call({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "boom" } })).json()
        expect(boom.result.isError).toBe(true)
        expect(boom.result.content[0].text).toContain("Aucun joueur")
        const unknown = await (await call({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "nope" } })).json()
        expect(unknown.error.code).toBe(-32602)
    })
    it("notification : 202 sans corps", async () => {
        const r = await call({ jsonrpc: "2.0", method: "notifications/initialized" })
        expect(r.status).toBe(202)
    })
})

describe("outils réels", () => {
    it("4 outils, un seul qui écrit ; l'écriture est conditionnelle et ne touche jamais la sauvegarde", () => {
        const src = fs.readFileSync(path.join(process.cwd(), "src/lib/mcp/tools.ts"), "utf8")
        expect([...src.matchAll(/name: "([a-z_]+)",\r?\n\s+title/g)].map((m) => m[1])).toEqual(["list_players", "get_player", "get_inbox", "give_energy"])
        expect(src.match(/readOnlyHint: false/g)).toHaveLength(1)
        expect(src).toContain("where: { userId: u.id, energyGrantPending: before.energyGrantPending, energyGrantNote: before.energyGrantNote }")
        expect(src).not.toMatch(/gamebookProgress\.(update|upsert|create)/)
    })
})
