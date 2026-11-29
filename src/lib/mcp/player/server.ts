// src/lib/mcp/player/server.ts
//
// 🔌 CONNECTEUR DES JOUEURS — adresse à coller dans Claude : https://<site>/api/mcp/joueur
// Sa propre connexion OAuth (issuer = cette adresse ; métadonnées sous /.well-known/…/api/mcp/joueur), séparée de
// celle du créateur (/api/mcp) : clé différente, page différente, un jeton de l'un ne vaut rien chez l'autre.

import prisma from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { dispatch, json, publicOrigin } from "../server"
import { derivePlayerKey, codeFingerprint, playerFromAuthorization } from "./oauth"
import { playerTools, type PlayerRow } from "./tools"

export const PLAYER_PATH = "/api/mcp/joueur"
export const playerResource = (origin: string) => `${origin}${PLAYER_PATH}`
export const playerKey = () => derivePlayerKey(process.env.NEXTAUTH_SECRET)

export const PLAYER_INSTRUCTIONS =
    "Connecteur PushQuest (« Pompes entre potes ») du joueur connecté : il n'agit QUE sur son propre compte. " +
    "Pour encoder : log_sets, une valeur par série (« 3×20 pompes » = pushups [20,20,20]), gainage en secondes. " +
    "Le jour par défaut est aujourd'hui (heure de Paris) ; on peut encoder jusqu'à J-3. Si la demande est ambiguë " +
    "(exercice, nombre, jour), demande avant d'encoder. Après l'encodage, dis ce qui a été ajouté et ce qu'il reste " +
    "pour le quota du jour. En cas d'erreur juste après, undo_sets avec les set_ids reçus. Réponds en français."

const PLAYER_SELECT = { id: true, nickname: true, league: true, onboardingStartedAt: true, isGuest: true, isSystem: true, isTester: true, password: true }

/** Comptes qui ne peuvent pas utiliser ce connecteur (mode fun, comptes système et testeur). */
export const playerBlocked = (u: { isGuest: boolean; isSystem: boolean; isTester: boolean }) => u.isGuest || u.isSystem || u.isTester

/** Le joueur d'un jeton, s'il existe toujours, a le même code et peut encore utiliser le connecteur. */
export async function loadPlayer(key: Buffer, sub: string, pv: string): Promise<PlayerRow | null> {
    const u = await (prisma as any).user.findUnique({ where: { id: sub }, select: PLAYER_SELECT })
    if (!u || playerBlocked(u) || codeFingerprint(key, String(u.password ?? "")) !== pv) return null
    const { password: _pw, ...row } = u
    return row as PlayerRow
}

export async function handlePlayerMcp(req: Request): Promise<Response> {
    const origin = publicOrigin(req)
    const key = playerKey()
    if (!key) return json({ error: "server_error", error_description: "Connecteur non configuré (NEXTAUTH_SECRET absent)." }, 503)
    const claims = playerFromAuthorization(key, req.headers.get("authorization"), playerResource(origin))
    const user = claims && (await loadPlayer(key, claims.sub, claims.pv))
    if (!user) {
        return json({ error: "invalid_token" }, 401, { "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${PLAYER_PATH}"` })
    }
    return dispatch(req, playerTools(user), origin, { name: "pushquest-joueur", title: "PushQuest", instructions: PLAYER_INSTRUCTIONS })
}

export const playerResourceMetadata = (origin: string) => ({
    resource: playerResource(origin),
    authorization_servers: [playerResource(origin)],
    bearer_methods_supported: ["header"],
    resource_name: "PushQuest",
})

export const playerServerMetadata = (origin: string) => ({
    issuer: playerResource(origin),
    authorization_endpoint: `${origin}${PLAYER_PATH}/oauth/authorize`,
    token_endpoint: `${origin}${PLAYER_PATH}/oauth/token`,
    registration_endpoint: `${origin}${PLAYER_PATH}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
})

/**
 * Le joueur connecté au jeu dans CE navigateur (cookie de session PushQuest), s'il peut utiliser le connecteur.
 * Même confiance que le jeu lui-même : qui a la session joue déjà sous ce compte. Sert quand le code est oublié.
 */
export async function sessionPlayer(): Promise<{ id: string; nickname: string; password: string } | null> {
    try {
        const s = (await getServerSession(authOptions)) as any
        const id = s?.user?.id
        if (!id || s.user.expired) return null
        const u = await (prisma as any).user.findUnique({ where: { id }, select: { id: true, nickname: true, password: true, isGuest: true, isSystem: true, isTester: true } })
        return u && !playerBlocked(u) ? { id: u.id, nickname: String(u.nickname).trim(), password: String(u.password ?? "") } : null
    } catch {
        return null
    }
}
