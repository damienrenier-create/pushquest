// src/lib/mcp/server.ts
//
// 🔌 CONNECTEUR CLAUDE — le protocole MCP (JSON-RPC 2.0, « Streamable HTTP » sans état : une requête POST, une réponse
// JSON, pas de flux SSE). Les routes (app/api/mcp, app/.well-known, app/api/mcp/oauth/*) ne font que brancher ce module.

import { accessAllowed, deriveKey } from "./oauth"

export const SERVER_INSTRUCTIONS =
    "Outils du CRÉATEUR de PushQuest (Sartay). Les joueurs se désignent par leur pseudo. Pour offrir de l'énergie : " +
    "vérifie d'abord le joueur avec get_player (monde, énergie, cadeau déjà en attente), puis give_energy. Un compte « fun » " +
    "ne doit jamais lire de mot de muscu. Réponds en français."

export type ToolLike = { name: string; title?: string; description: string; inputSchema: Record<string, unknown>; annotations?: Record<string, unknown>; run: (a: Record<string, unknown>) => Promise<unknown> }

type RpcError = Error & { code?: number }
const rpcError = (code: number, message: string): RpcError => Object.assign(new Error(message), { code })

/** Ce que le serveur dit de lui à l'ouverture (créateur par défaut ; le connecteur des joueurs a le sien). */
export type ServerInfo = { name: string; title: string; instructions: string }
const CREATOR_INFO: ServerInfo = { name: "pushquest", title: "PushQuest", instructions: SERVER_INSTRUCTIONS }

export async function rpc(msg: { method: string; params?: Record<string, any> }, tools: ToolLike[], origin: string, info: ServerInfo = CREATOR_INFO): Promise<unknown> {
    const { method, params = {} } = msg
    if (method === "initialize") {
        return {
            protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: info.name, title: info.title, version: "1.0.0", websiteUrl: origin },
            instructions: info.instructions,
        }
    }
    if (method === "ping") return {}
    if (method === "tools/list") return { tools: tools.map(({ run: _run, ...t }) => t) }
    if (method === "tools/call") {
        const tool = tools.find((t) => t.name === params.name)
        if (!tool) throw rpcError(-32602, `Outil inconnu : ${params.name}`)
        try {
            const out = await tool.run((params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<string, unknown>)
            return { content: [{ type: "text", text: JSON.stringify(out, null, 2) }] }
        } catch (e) {
            // Erreur de l'outil (joueur introuvable, montant refusé…) : rendue au modèle, qui peut corriger et réessayer.
            return { content: [{ type: "text", text: (e as Error).message || "Erreur inconnue." }], isError: true }
        }
    }
    throw rpcError(-32601, `Méthode inconnue : ${method}`)
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } })

/** Adresse publique du serveur (production : https://pushquest.vercel.app). MCP_PUBLIC_ORIGIN l'impose si besoin. */
export function publicOrigin(req: Request): string {
    const forced = process.env.MCP_PUBLIC_ORIGIN?.trim()
    if (forced) return forced.replace(/\/+$/, "")
    const url = new URL(req.url)
    const host = req.headers.get("x-forwarded-host") ?? url.host
    const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")
    return `${proto}://${host}`
}
export const resourceOf = (origin: string) => `${origin}/api/mcp`

export function connectorKey(): Buffer | null {
    return deriveKey(process.env.NEXTAUTH_SECRET, process.env.MCP_PASSWORD_HASH)
}

/** POST /api/mcp : jeton exigé, puis un message JSON-RPC (ou un lot). */
export async function handleMcp(req: Request, tools: ToolLike[], key: Buffer | null = connectorKey()): Promise<Response> {
    const origin = publicOrigin(req)
    if (!key) return json({ error: "server_error", error_description: "Connecteur non configuré (MCP_PASSWORD_HASH absent)." }, 503)
    if (!accessAllowed(key, req.headers.get("authorization"), resourceOf(origin))) {
        return json({ error: "invalid_token" }, 401, { "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"` })
    }
    return dispatch(req, tools, origin)
}

/** Après le contrôle du jeton : POST seulement, puis un message JSON-RPC (ou un lot). */
export async function dispatch(req: Request, tools: ToolLike[], origin: string, info: ServerInfo = CREATOR_INFO): Promise<Response> {
    if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } })
    let body: unknown
    try { body = await req.json() } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400) }
    const one = async (m: any) => {
        if (!m || typeof m !== "object" || m.jsonrpc !== "2.0" || typeof m.method !== "string") return { jsonrpc: "2.0", id: m?.id ?? null, error: { code: -32600, message: "Invalid Request" } }
        if (m.id === undefined || m.id === null) return null // notification : pas de réponse
        return rpc(m, tools, origin, info).then(
            (result) => ({ jsonrpc: "2.0", id: m.id, result }),
            (e: RpcError) => ({ jsonrpc: "2.0", id: m.id, error: { code: e.code ?? -32603, message: e.message } }),
        )
    }
    if (Array.isArray(body)) {
        const out = (await Promise.all(body.map(one))).filter(Boolean)
        return out.length ? json(out) : new Response(null, { status: 202 })
    }
    const r = await one(body)
    return r ? json(r) : new Response(null, { status: 202 })
}

export const resourceMetadata = (origin: string) => ({
    resource: resourceOf(origin),
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
    resource_name: "PushQuest (créateur)",
})

export const serverMetadata = (origin: string) => ({
    issuer: origin,
    authorization_endpoint: `${origin}/api/mcp/oauth/authorize`,
    token_endpoint: `${origin}/api/mcp/oauth/token`,
    registration_endpoint: `${origin}/api/mcp/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
})

export { json }
