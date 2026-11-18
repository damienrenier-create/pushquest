import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
    ARTISANE_LINES, ARTISANE_LOCKED_LINE, ARTISANE_NEED_LEAGUE_LINE, ARTISANE_CAP_LINE, ARTISANE_REPLAY_LINE,
    ARTISANE_CAP_BRONZE_LINE, artisaneCapLine, ARTISANE_PRECISION_NOTE, ARTISANE_FUSION_NOTE, ARTISANE_EVA_NOTE,
    ARTISANE_TRADE_NOTE, artisaneHpNote, pieceReplacedLine, heldItemReturnsLine, pieceStoredLine, heldItemReturnedLine,
    PIECE_STAT_SHORT, pieceEffectText, fusionPieceLine, carriedPieceLine, PIECE_HP_SHEET_NOTE, pieceSheetLine,
    PIECE_ACTIVE_TITLE, pieceActiveThisTurn, pieceDestroyedLine, pieceLeavesLine, pieceLostLine, pieceArrivesLine,
    pnjTradeOfferLines, CRAFT_STATS, CRAFT_ITEM_NAMES, type PieceData,
} from "./artisane"
import { HH_TRADER_OFFER_LINES } from "./hauntedNpcs"
import { caveTradeConfig } from "./caveTrader"
import { createMonInstance } from "../battle/factory"
import { fullStats } from "../battle/stats"
import { getSpecies } from "./species"

// TEXTES DES PIÈCES DE L'ARTISANE (Sartay, 18/11/2026 — « que toutes les pièces fonctionnent pour de vrai », spéc §8) : ce que
// l'Artisane, la fiche, l'Atelier de fusion, les aperçus, le combat et les confirmations de départ disent des pièces.
const NOT_FOR_FUN = /pompe|squat|quota|séance|sueur|transpir|workout|vraie vie|encod|(?<!\p{L})reps?(?!\p{L})/iu // = funWording.test.ts
const ROOT = process.cwd()
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8")

/** Une pièce de chaque stat (valeurs de bord comprises) pour faire parler tous les gabarits. */
const SAMPLES: PieceData[] = CRAFT_STATS.flatMap((stat) => [
    { stat, pct: 10, precision: stat === "hp" ? 100 : 20 },
    { stat, pct: 40, precision: 100 },
])

/** Tous les textes NOUVEAUX ou MODIFIÉS de l'interface des pièces, rendus avec des valeurs réelles. */
function allNewTexts(): string[] {
    const name = "Croc de guerre", held = "Restes"
    const out: string[] = [
        ARTISANE_LINES[1], ARTISANE_CAP_BRONZE_LINE, artisaneCapLine(false), artisaneCapLine(true), ARTISANE_PRECISION_NOTE,
        ...[7, 8, 9, 10, 11, 12].map((used) => artisaneCapLine(false, used)), // vrai reste après le bronze (relecture R3)
        ARTISANE_FUSION_NOTE, ARTISANE_EVA_NOTE, ARTISANE_TRADE_NOTE, PIECE_HP_SHEET_NOTE, PIECE_ACTIVE_TITLE,
        pieceReplacedLine(name), heldItemReturnsLine(held), pieceStoredLine(name), heldItemReturnedLine(held),
        pieceDestroyedLine(name), pieceLeavesLine(name), pieceLostLine(name), pieceArrivesLine(name),
        ...Object.values(PIECE_STAT_SHORT),
        ...pnjTradeOfferLines(HH_TRADER_OFFER_LINES, { name }), ...pnjTradeOfferLines(caveTradeConfig(true).offer, { name }),
    ]
    for (const p of [10, 20, 30, 40]) out.push(artisaneHpNote(p))
    for (const p of SAMPLES) {
        out.push(pieceEffectText(p), fusionPieceLine(p, name, "Ténèbrir"), fusionPieceLine(p, undefined, "Ténèbrir"), carriedPieceLine(p))
        out.push(pieceSheetLine(p, 48, 67))
        for (const n of CRAFT_ITEM_NAMES[p.stat]) out.push(fusionPieceLine(p, n, "Ténèbrir"), pieceLeavesLine(n))
    }
    return out
}

describe("Pièces de l'Artisane — aucun mot interdit en mode fun dans les nouveaux textes", () => {
    it("chaque texte (répliques, devis, fiche, Atelier, aperçus, combat, confirmations) passe le filtre du mode fun", () => {
        const texts = allNewTexts()
        expect(texts.length).toBeGreaterThan(100)
        for (const t of texts) expect(t, t).not.toMatch(NOT_FOR_FUN)
    })
    it("les textes visibles de l'Artisane et des confirmations ne contiennent aucun mot interdit non plus (source)", () => {
        for (const rel of ["src/app/gamebook/yellow/ArtisanePanel.tsx", "src/app/gamebook/yellow/FusionPreviewCard.tsx", "src/app/gamebook/yellow/FusionCompareView.tsx"]) {
            const src = read(rel)
            const strings = [...src.matchAll(/"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)].map((m) => m[1] ?? m[2] ?? "")
            for (const s of strings) expect(s, `${rel} : ${s}`).not.toMatch(NOT_FOR_FUN)
        }
    })
})

describe("Pièces de l'Artisane — textes justes (spéc §8)", () => {
    it("plafond : « six de plus » à 6/6 avant la Ligue de Fusion bronze ; « définitivement » réservé au 12/12", () => {
        expect(artisaneCapLine(false)).toBe(ARTISANE_CAP_BRONZE_LINE)
        expect(ARTISANE_CAP_BRONZE_LINE).toContain("Ligue de Fusion (palier bronze)")
        expect(ARTISANE_CAP_BRONZE_LINE).toContain("six de plus")
        expect(ARTISANE_CAP_BRONZE_LINE).not.toContain("définitivement")
        expect(artisaneCapLine(true)).toBe(ARTISANE_CAP_LINE)
        expect(ARTISANE_CAP_LINE).toContain("définitivement")
    })
    it("plafond : la réplique dit le VRAI reste après le bronze (compteur hérité au-delà de 6), « définitivement » dès 12/12 (relecture R3)", () => {
        expect(artisaneCapLine(false, 6)).toBe(ARTISANE_CAP_BRONZE_LINE)
        expect(artisaneCapLine(false, 9)).toBe("« Reviens quand tu auras vaincu la Ligue de Fusion (palier bronze) : je pourrai t'en forger trois de plus. »")
        expect(artisaneCapLine(false, 11)).toContain("une de plus")
        expect(artisaneCapLine(false, 12)).toBe(ARTISANE_CAP_LINE) // avant : « six de plus » à 12/12
        expect(artisaneCapLine(true, 12)).toBe(ARTISANE_CAP_LINE)
    })
    it("répliques exactes demandées par Sartay", () => {
        expect(artisaneHpNote(30)).toBe("PV max +30 % — les PV en plus sont donnés tout de suite")
        expect(ARTISANE_PRECISION_NOTE).toBe("suit le potentiel de ton Daemon (shiny → 100 %), jamais moins que le jour de la forge")
        expect(ARTISANE_FUSION_NOTE).toBe("En fusion, la pièce suit son Daemon : la chimère la porte avec le même effet et la même précision.")
        expect(ARTISANE_EVA_NOTE).toBe("Sans effet contre Tunnel, Vol, Mitra-Poing et les attaques qui ne ratent jamais.")
        expect(ARTISANE_TRADE_NOTE).toBe("Si ton Daemon change de dresseur, sa pièce part avec lui. Le relâcher la détruit.")
        expect(pieceReplacedLine("Croc de guerre")).toBe("Il porte déjà « Croc de guerre » : elle sera rangée au sac.")
        expect(heldItemReturnsLine("Restes")).toBe("Son objet tenu (Restes) retournera au sac.")
        expect(pieceDestroyedLine("Croc de guerre")).toBe("Sa pièce de l'Artisane (Croc de guerre) sera détruite.")
        expect(pieceLeavesLine("Croc de guerre")).toBe("Sa pièce de l'Artisane (Croc de guerre) partira avec lui.")
        expect(pieceLostLine("Croc de guerre")).toBe("Sa pièce de l'Artisane (Croc de guerre) sera perdue.")
    })
    it("la réplique d'accueil parle de « pièce », plus d'« objet » forgé", () => {
        expect(ARTISANE_LINES.join(" ")).toContain("une pièce FORGÉE SUR MESURE")
        for (const l of [...ARTISANE_LINES, ARTISANE_LOCKED_LINE, ARTISANE_NEED_LEAGUE_LINE, ARTISANE_CAP_LINE, ARTISANE_REPLAY_LINE]) {
            expect(l, l).not.toMatch(/objet (forgé|signature)/i)
        }
    })
    it("fiche du Daemon : « Attaque 48 → 67 quand la pièce s'active (précision 60 %) » ; PV : « PV max, pièce comprise » ; Esquive : D4 rappelée", () => {
        expect(pieceSheetLine({ stat: "atk", pct: 40, precision: 60 }, 48, 67)).toBe("⚒️ Attaque 48 → 67 quand la pièce s'active (précision 60 %)")
        expect(pieceSheetLine({ stat: "hp", pct: 20, precision: 100 }, 0, 0)).toBe("⚒️ PV max, pièce comprise (+20 %)")
        const eva = pieceSheetLine({ stat: "eva", pct: 30, precision: 60 }, 0, 0)
        expect(eva).toContain("précision adverse −30 % quand la pièce s'active (précision 60 %)")
        expect(eva).toContain(ARTISANE_EVA_NOTE)
    })
    it("fiche du Daemon : la valeur « quand la pièce s'active » est celle du combat (même fullStats, drapeau du tirage allumé)", () => {
        const m = createMonInstance("tonytony", 50)
        m.shiny = false; m.heldItem = undefined // arrondis simples : ni ×1,1 du shiny ni objet tenu
        m.signatureItem = { stat: "atk", pct: 40, precision: 60 }
        const sp = getSpecies(m.speciesId)!
        const off = fullStats(m, sp).atk, on = fullStats({ ...m, sigActive: true }, sp).atk
        const bare = fullStats({ ...m, signatureItem: undefined }, sp).atk
        expect(off).toBe(bare)                                      // pièce éteinte : la stat affichée n'a pas la pièce
        expect(on).toBe(Math.floor(bare * 1.4))                     // pièce active : +40 % (Daemon non shiny, sans objet)
        expect(pieceSheetLine(m.signatureItem, off, on)).toBe(`⚒️ Attaque ${off} → ${on} quand la pièce s'active (précision 60 %)`)
        // Pièce PV : déjà comprise dans le PV max affiché (toujours active).
        m.signatureItem = { stat: "hp", pct: 20, precision: 100 }
        expect(fullStats(m, sp).hp).toBe(Math.floor(fullStats({ ...m, signatureItem: undefined }, sp).hp * 1.2))
    })
    it("Atelier / aperçus : la pièce PORTÉE par la fusion, exemple de la spéc", () => {
        expect(fusionPieceLine({ stat: "spc", pct: 40, precision: 100 }, "Orbe psychique", "Ténèbrir"))
            .toBe("⚒️ Orbe psychique (Ténèbrir) : Spécial +40 % à chaque tour (précision 100 %)")
        expect(fusionPieceLine({ stat: "hp", pct: 20, precision: 100 }, "", "Ténèbrir")).toBe("⚒️ Pièce de l'Artisane (Ténèbrir) : PV max +20 %, toujours actifs")
        expect(carriedPieceLine({ stat: "eva", pct: 10, precision: 20 })).toBe("⚒️ Pièce de l'Artisane : Esquive +10 % à chaque tour (précision 20 %)")
    })
    it("troc de PNJ : l'avertissement arrive juste AVANT la question Ⓐ/Ⓑ ; sans pièce, le dialogue est le MÊME tableau", () => {
        expect(pnjTradeOfferLines(HH_TRADER_OFFER_LINES, undefined)).toBe(HH_TRADER_OFFER_LINES)
        expect(pnjTradeOfferLines(HH_TRADER_OFFER_LINES, null)).toBe(HH_TRADER_OFFER_LINES)
        const withPiece = pnjTradeOfferLines(HH_TRADER_OFFER_LINES, { name: "Croc de guerre" })
        expect(withPiece).toHaveLength(HH_TRADER_OFFER_LINES.length + 1)
        expect(withPiece[withPiece.length - 1]).toBe(HH_TRADER_OFFER_LINES[HH_TRADER_OFFER_LINES.length - 1]) // la question reste la dernière
        expect(withPiece[withPiece.length - 2]).toBe("⚠️ Sa pièce de l'Artisane (Croc de guerre) sera perdue.")
        expect(HH_TRADER_OFFER_LINES.some((l) => l.includes("pièce"))).toBe(false) // la constante n'est jamais modifiée
    })
})

describe("Combat : icône ⚒️ quand la pièce s'active CE tour (spéc §8)", () => {
    it("allumée par sigActive / sigActive2, jamais pour une pièce PV ni sans pièce", () => {
        const atk = { stat: "atk", pct: 40, precision: 60 }, hp = { stat: "hp", pct: 20, precision: 100 }
        expect(pieceActiveThisTurn({})).toBe(false)
        expect(pieceActiveThisTurn({ signatureItem: atk })).toBe(false)                      // pas encore tiré
        expect(pieceActiveThisTurn({ signatureItem: atk, sigActive: false })).toBe(false)
        expect(pieceActiveThisTurn({ signatureItem: atk, sigActive: true })).toBe(true)
        expect(pieceActiveThisTurn({ signatureItem: hp, sigActive: true })).toBe(false)       // PV : toujours active, pas d'icône
        expect(pieceActiveThisTurn({ sigActive: true })).toBe(false)                          // drapeau sans pièce (état ancien)
        expect(pieceActiveThisTurn({ signatureItem: hp, signatureItem2: atk, sigActive2: true })).toBe(true) // fusion : pièce 2
    })
    it("le HUD réel (BattleScreen → MonInfo) l'affiche pour le Daemon actif des DEUX camps, sans message par tour", () => {
        const src = read("src/app/gamebook/yellow/battle/BattleScreen.tsx")
        // (relecture R3) allumée seulement pendant la LECTURE du tour qui l'a tirée : au menu de choix, le tirage affiché serait
        //   celui du tour passé (le tour suivant tire à nouveau).
        expect(src).toContain("const pieceLit = !playbackDone")
        expect(src).toContain("pieceOn={pieceLit && pieceActiveThisTurn(player)}")
        expect(src).toContain("pieceOn={pieceLit && !previewEnemy && pieceActiveThisTurn(showEnemy)}")
        expect(src).toContain("title={PIECE_ACTIVE_TITLE}")
    })
})

describe("Interface des pièces — câblage (spéc §8)", () => {
    it("Artisane : toutes les pièces du monde (équipe ET PC « (au PC) »), devis et bouton Équiper qui disent ce qui bouge", () => {
        const src = read("src/app/gamebook/yellow/ArtisanePanel.tsx")
        expect(src).toContain(`for (const m of player.pc) monByUid.set(m.uid, { m, inPc: true })`)
        expect(src).toContain(`owner.inPc ? " (au PC)" : ""`)
        expect(src).toContain("pieceReplacedLine(monPiece.name)")
        expect(src).toContain("heldItemReturnsLine(monHeld)")
        expect(src).toContain("pieceReplacedLine(other.name)")
        expect(src).toContain("heldItemReturnsLine(held)")
        expect(src).toContain("artisaneCapLine(craftFusionBronzeBeaten(), used)") // (relecture R3) le compteur dit le vrai reste
        expect(src).toContain("artisaneHpNote(pct)")
        expect(src).not.toContain("+PV à l'entrée en jeu")
        expect(src).not.toMatch(/objets? signature/i) // « pièce de l'Artisane » partout dans son interface
    })
    it("aperçus de fusion : parents = stats GÉNÉTIQUES (fusionParentFromInstance), plus fullStats ; ligne des pièces portées", () => {
        const cmp = read("src/app/gamebook/yellow/FusionCompareView.tsx")
        expect(cmp).toContain("const statsA = pa.stats, statsB = pb.stats")
        expect(cmp).not.toMatch(/fullStats\(/)
        const ydc = read("src/app/gamebook/yellow/YellowDevClient.tsx")
        expect(ydc).not.toContain("stats: fullStats(picks[0]")
        expect(ydc).not.toContain("stats: fullStats(draftA")
        expect(ydc).toContain("pieces={fusionPieceLinesFor(picks[0], picks[1])}")
        expect(ydc).toContain("pieces={draftA && draftB ? fusionPieceLinesFor(draftA, draftB) : undefined}")
    })
    it("confirmations : relâcher (détruite), vendre / échanger (partira avec lui), troc de PNJ (perdue)", () => {
        const ydc = read("src/app/gamebook/yellow/YellowDevClient.tsx")
        expect(ydc).toContain("pieceDestroyedLine(relPiece.name)")    // relâcher depuis le PC
        expect(ydc).toContain("pieceDestroyedLine(p.name)")           // relâcher un meme de clan (mode fun)
        expect(ydc).toContain("pieceLeavesLine(p.name)")              // échange au casino
        expect(ydc).toContain("pieceLostLine(p.name)")                // Crocavern (PNJ 6)
        expect(read("src/app/gamebook/yellow/TrocPanel.tsx")).toContain("pieceLeavesLine(p.name)")   // étal : dépôt / offre
        expect(read("src/app/gamebook/yellow/WantedTab.tsx")).toContain("pieceLeavesLine(piece.name)") // recherches : vente
        const gs = read("src/lib/gamebook/yellow/store/gameStore.ts")
        expect(gs.match(/pnjTradeOfferLines\(/g)?.length).toBe(2)     // Brocanteur + Dénicheur
    })
    it("fiche du Daemon : la pièce est lue sur l'instance (live.signatureItem), la même source que le combat", () => {
        const ydc = read("src/app/gamebook/yellow/YellowDevClient.tsx")
        expect(ydc).toContain("const livePiece = sanitizePiece(live.signatureItem)")
        expect(ydc).toContain("fullStats({ ...live, sigActive: true }, sp)[livePiece.stat]")
        expect(ydc).toContain("pieceSheetLine(livePiece,")
    })
})
