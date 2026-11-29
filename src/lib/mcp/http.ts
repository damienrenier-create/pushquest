// src/lib/mcp/http.ts — petits utilitaires HTTP des routes du connecteur Claude.

/** Corps d'une requête OAuth : formulaire (la norme) ou JSON (toléré). Valeurs en chaînes seulement. */
export async function readParams(req: Request): Promise<Record<string, string>> {
    const type = req.headers.get("content-type") ?? ""
    let raw: Record<string, unknown> = {}
    try {
        if (type.includes("application/json")) raw = ((await req.json()) ?? {}) as Record<string, unknown>
        else raw = Object.fromEntries(new URLSearchParams(await req.text()))
    } catch { raw = {} }
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === "string")) as Record<string, string>
}

/**
 * Page HTML du connecteur. `returnTo` = l'adresse de retour (déjà vérifiée) de l'appli : Chrome applique `form-action`
 * aussi à la REDIRECTION qui suit le formulaire, donc sans son origine le 303 vers claude.ai est bloqué et
 * « Autoriser » ne fait rien (bug vu par Sartay le 29/11/2026).
 */
export const html = (body: string, status = 200, returnTo?: string) => {
    let back = ""
    try { if (returnTo) back = " " + new URL(returnTo).origin } catch { back = "" }
    return new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${back}; frame-ancestors 'none'` } })
}

/** Redirection 303 (après un POST de formulaire, le navigateur suit en GET). */
export const seeOther = (location: string) => new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } })
