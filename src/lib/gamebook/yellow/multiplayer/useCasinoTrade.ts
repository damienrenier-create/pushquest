"use client"

// Nexus Jaune Éclair — ÉCHANGE 1:1 dans le casino (RECO 4).
//
// Machine à états calquée sur useCasinoChallenge :
//   trade:offer   → A propose un Daemon à B
//   trade:respond → B accepte en proposant SON Daemon (ou refuse)
//   trade:confirm → l'un des deux confirme (il faut les DEUX confirmations)
//   trade:cancel  → annulation
// Quand les deux ont confirmé → onComplete(donné, reçu) exécute le swap des DEUX
// côtés (chacun retire son Daemon offert et ajoute celui reçu).
//
// Identité injectée serveur (anti-usurpation). Un seul échange à la fois ; occupé
// (en combat / déjà en échange) → refuse les offres entrantes. Timeout de sécurité.
//
// ARTISANE (Sartay, 18/11/2026, D3) — la pièce PART AVEC SON DAEMON : chaque offre/réponse transporte `data: { mon, piece }`
// (tradePayloadOf : le Daemon SANS champ de pièce + sa pièce explicite et bornée). Le Daemon reçu est nettoyé de tout champ
// de pièce (jamais cru) et la pièce reçue est rebornée (sanitizeTradePiece), puis remise à onComplete → executeTrade, qui la
// range dans le sac du receveur et retire la nôtre. Rien ne bouge tant que les DEUX n'ont pas confirmé.

import { useEffect, useRef, useState, useCallback } from "react"
import { getPusherClient, PUSHER_CLIENT_ENABLED } from "@/lib/pusher-client"
import type { MonInstance } from "@/lib/gamebook/yellow/battle/types"
import { tradePayloadOf } from "@/lib/gamebook/yellow/store/playerStore"
import { sanitizeTradePiece, withoutPieceFields, type TradePiece } from "@/lib/gamebook/yellow/data/artisane"
import { mpLog } from "./mp"

const CHANNEL = "yellow_casino"
const TRADE_TIMEOUT_MS = 90000

export interface TradeSession {
    tradeId: string
    partnerUserId: string
    partnerNickname: string
    myMon: MonInstance | null    // ce que J'offre
    theirMon: MonInstance | null // ce qu'IL offre (sans aucun champ de pièce : jamais cru)
    theirPiece?: TradePiece      // ARTISANE : la pièce qui accompagne SON Daemon (rebornée), s'il en porte une
    myConfirmed: boolean
    theirConfirmed: boolean
    role: "A" | "B"              // A = initiateur, B = répondeur
}

interface TradeMsg {
    type: string
    userId?: string
    nickname?: string
    targetUserId?: string
    battleId?: string // réutilisé comme tradeId
    accepted?: boolean
    data?: { mon?: MonInstance; piece?: unknown } // piece = pièce de l'Artisane du Daemon (forme explicite, rebornée à la réception)
}

/** ARTISANE (Sartay, 18/11/2026) — le Daemon d'en face SANS aucun champ de pièce, et sa pièce explicite rebornée. */
function readTheirs(data: TradeMsg["data"]): { theirMon: MonInstance; theirPiece?: TradePiece } | null {
    if (!data?.mon) return null
    const theirPiece = sanitizeTradePiece(data.piece)
    return theirPiece ? { theirMon: withoutPieceFields(data.mon), theirPiece } : { theirMon: withoutPieceFields(data.mon) }
}

function post(body: Record<string, unknown>, keepalive = false) {
    try {
        void fetch("/api/gamebook/yellow/broadcast", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ channel: CHANNEL, ...body }),
            keepalive,
        })
    } catch { /* best-effort */ }
}

export function useCasinoTrade(opts: {
    active: boolean
    myUserId: string
    busy: boolean
    onComplete: (give: MonInstance, receive: MonInstance, receivePiece?: TradePiece) => void // receivePiece → executeTrade
    onClosed?: (reason: string) => void // #13 : feedback (refus / expiration / départ)
}) {
    const { active, myUserId, busy, onComplete, onClosed } = opts
    const [session, setSession] = useState<TradeSession | null>(null)
    const sessionRef = useRef<TradeSession | null>(null); sessionRef.current = session
    const busyRef = useRef(busy); busyRef.current = busy
    const onCompleteRef = useRef(onComplete); onCompleteRef.current = onComplete
    const onClosedRef = useRef(onClosed); onClosedRef.current = onClosed

    // Si les deux ont confirmé ET les deux Daemons sont posés → swap + clôture.
    const settle = useCallback((s: TradeSession): TradeSession | null => {
        if (s.myConfirmed && s.theirConfirmed && s.myMon && s.theirMon) {
            mpLog("trade", "double confirm → swap")
            // Le Daemon reçu retient son dresseur d'ORIGINE : préservé en multi-hop, sinon = le donneur.
            const received: MonInstance = { ...s.theirMon, originalTrainerName: s.theirMon.originalTrainerName ?? s.partnerNickname }
            onCompleteRef.current(s.myMon, received, s.theirPiece)
            return null
        }
        return s
    }, [])

    // A initie : offre `mon` à toUser.
    const startOffer = useCallback((toUserId: string, toNickname: string, mon: MonInstance) => {
        if (sessionRef.current || busyRef.current) return
        const tradeId = `${myUserId}_${toUserId}_${Date.now()}`
        setSession({ tradeId, partnerUserId: toUserId, partnerNickname: toNickname, myMon: mon, theirMon: null, myConfirmed: false, theirConfirmed: false, role: "A" })
        post({ type: "trade:offer", targetUserId: toUserId, battleId: tradeId, data: tradePayloadOf(mon) })
    }, [myUserId])

    // B répond à l'offre entrante en proposant `mon` (null = refuse).
    const acceptWith = useCallback((mon: MonInstance | null) => {
        setSession((s) => {
            if (!s || s.role !== "B" || s.myMon) return s
            if (!mon) {
                post({ type: "trade:respond", targetUserId: s.partnerUserId, battleId: s.tradeId, accepted: false })
                return null
            }
            post({ type: "trade:respond", targetUserId: s.partnerUserId, battleId: s.tradeId, accepted: true, data: tradePayloadOf(mon) })
            return { ...s, myMon: mon }
        })
    }, [])

    const confirm = useCallback(() => {
        setSession((s) => {
            if (!s || !s.myMon || !s.theirMon || s.myConfirmed) return s
            post({ type: "trade:confirm", targetUserId: s.partnerUserId, battleId: s.tradeId })
            return settle({ ...s, myConfirmed: true })
        })
    }, [settle])

    const cancel = useCallback(() => {
        const s = sessionRef.current
        if (!s) return
        post({ type: "trade:cancel", targetUserId: s.partnerUserId, battleId: s.tradeId })
        setSession(null)
    }, [])

    useEffect(() => {
        if (!active || !PUSHER_CLIENT_ENABLED || !myUserId) return
        const client = getPusherClient()
        if (!client) return
        const channel = client.subscribe(`gamebook-${CHANNEL}`)

        const onOffer = (d: TradeMsg) => {
            const theirs = readTheirs(d.data)
            if (!d.userId || d.userId === myUserId || d.targetUserId !== myUserId || !d.battleId || !theirs) return
            if (busyRef.current || sessionRef.current) {
                post({ type: "trade:respond", targetUserId: d.userId, battleId: d.battleId, accepted: false })
                return
            }
            mpLog("trade↙", "offre reçue de", d.nickname)
            setSession({ tradeId: d.battleId, partnerUserId: d.userId, partnerNickname: d.nickname ?? "?", myMon: null, ...theirs, myConfirmed: false, theirConfirmed: false, role: "B" })
        }
        const onRespond = (d: TradeMsg) => {
            if (d.targetUserId !== myUserId) return
            setSession((s) => {
                if (!s || s.tradeId !== d.battleId) return s
                const theirs = readTheirs(d.data)
                if (!d.accepted || !theirs) { onClosedRef.current?.("L'échange a été refusé."); return null }
                return { ...s, ...theirs }
            })
        }
        const onConfirm = (d: TradeMsg) => {
            if (d.targetUserId !== myUserId) return
            setSession((s) => (s && s.tradeId === d.battleId ? settle({ ...s, theirConfirmed: true }) : s))
        }
        const onCancel = (d: TradeMsg) => {
            if (d.targetUserId !== myUserId) return
            setSession((s) => { if (s && s.tradeId === d.battleId) { onClosedRef.current?.("L'échange a été annulé."); return null } return s })
        }
        // #6 — si le partenaire quitte le casino/onglet pendant l'échange, on ferme le
        // modal au lieu de rester bloqué 90 s (le serveur diffuse player:disconnect).
        const onPartnerLeft = (d: TradeMsg) => {
            const s = sessionRef.current
            if (s && d.userId && d.userId === s.partnerUserId) {
                setSession(null)
                onClosedRef.current?.("Le dresseur a quitté l'échange.")
            }
        }

        channel.bind("trade:offer", onOffer)
        channel.bind("trade:respond", onRespond)
        channel.bind("trade:confirm", onConfirm)
        channel.bind("trade:cancel", onCancel)
        channel.bind("player:disconnect", onPartnerLeft)
        // PAGE QUITTÉE (navigation, cache « Précédent » de Safari…) avec un échange ouvert : on l'ANNULE des deux côtés.
        //   Sinon, revenir par « Précédent » rouvrait la fenêtre avec la confirmation de l'autre, qui avait déjà fermé
        //   l'échange chez lui (player:disconnect) : l'échange se faisait d'un seul côté (Daemon dupliqué / perdu).
        const onPageHide = () => {
            const s = sessionRef.current
            if (!s) return
            post({ type: "trade:cancel", targetUserId: s.partnerUserId, battleId: s.tradeId }, true)
            sessionRef.current = null
            setSession(null)
        }
        window.addEventListener("pagehide", onPageHide)
        return () => {
            window.removeEventListener("pagehide", onPageHide)
            channel.unbind("trade:offer", onOffer)
            channel.unbind("trade:respond", onRespond)
            channel.unbind("trade:confirm", onConfirm)
            channel.unbind("trade:cancel", onCancel)
            channel.unbind("player:disconnect", onPartnerLeft)
            // #6 — je pars avec un échange en cours → préviens le partenaire (sinon il
            // reste coincé sur un modal non fermable jusqu'au timeout).
            const s = sessionRef.current
            if (s) post({ type: "trade:cancel", targetUserId: s.partnerUserId, battleId: s.tradeId })
            setSession(null)
        }
    }, [active, myUserId, settle])

    // Timeout de sécurité (offre sans suite) — #13 : avec feedback explicite.
    useEffect(() => {
        if (!session) return
        const t = setTimeout(() => {
            setSession(null)
            onClosedRef.current?.("Échange expiré (aucune réponse).")
        }, TRADE_TIMEOUT_MS)
        return () => clearTimeout(t)
    }, [session])

    return { session, startOffer, acceptWith, confirm, cancel }
}
