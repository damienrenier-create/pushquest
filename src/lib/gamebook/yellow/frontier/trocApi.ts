// src/lib/gamebook/yellow/frontier/trocApi.ts
//
// USINE — LE GRAND MARCHAND : client de /api/gamebook/yellow/troc (échange asynchrone, escrow SOFT).
//   Les mutations renvoient { ok } — l'appelant ne pose/retire un drapeau qu'APRÈS un ok.
//   ARTISANE (Sartay, 18/11/2026, D3) : un Daemon déposé ou proposé part avec sa pièce — `{ mon, piece }` (tradePayloadOf :
//   le Daemon sans champ de pièce + sa pièce explicite et bornée) ; le serveur la range dans le JSON livré (packTradedMon).

import type { MonInstance } from "../battle/types"
import { tradePayloadOf } from "../store/playerStore"

const BASE = "/api/gamebook/yellow/troc"

export interface TrocListing { id: string; ownerId: string; ownerNickname: string; ownerUid?: string; monJson: unknown; wantNote?: string; createdAt: string }
export interface TrocOffer { id: string; listingId: string; ownerId: string; offererId: string; offererNickname: string; offererUid?: string; monJson: unknown; createdAt: string }
export interface TrocDelivery { id: string; recipientId: string; monJson: unknown | null; removeUid: string; unlockUid: string; reps: number; note: string; createdAt: string }
export interface TrocState {
    myListings: TrocListing[]
    otherListings: TrocListing[]
    offersReceived: TrocOffer[]
    offersSent: TrocOffer[]
    deliveries: TrocDelivery[]
}

const EMPTY: TrocState = { myListings: [], otherListings: [], offersReceived: [], offersSent: [], deliveries: [] }

export async function fetchTroc(): Promise<TrocState> {
    try {
        const r = await fetch(BASE)
        const j = await r.json()
        return { ...EMPTY, ...(j || {}) }
    } catch { return { ...EMPTY } }
}

async function post(body: Record<string, unknown>): Promise<any> {
    try {
        const r = await fetch(BASE, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        return await r.json()
    } catch { return { ok: false, reason: "unavailable" } }
}

export const postTrocDeposit = (mon: MonInstance, wantNote?: string) => post({ action: "deposit", ...tradePayloadOf(mon), wantNote: wantNote ?? "" })
export const postTrocWithdraw = (listingId: string) => post({ action: "withdraw", listingId })
export const postTrocOffer = (listingId: string, mon: MonInstance) => post({ action: "offer", listingId, ...tradePayloadOf(mon) })
export const postTrocCancelOffer = (offerId: string) => post({ action: "cancelOffer", offerId })
export const postTrocRespond = (offerId: string, accept: boolean) => post({ action: "respond", offerId, accept })
/** PEEK des livraisons (sans suppression). Le client applique puis acquitte via postTrocAck. */
export const postTrocClaim = (): Promise<{ ok: boolean; deliveries?: TrocDelivery[] }> => post({ action: "claim" })
export const postTrocAck = (ids: string[]) => post({ action: "ackClaim", ids })
