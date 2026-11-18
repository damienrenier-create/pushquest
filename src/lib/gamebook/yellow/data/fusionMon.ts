// src/lib/gamebook/yellow/data/fusionMon.ts
//
// FUSION — construction du BattleMon FUSIONNÉ (construct de combat éphémère) à partir de 2 Daemons.
// Branche le module PUR (fusionSpecies : la génétique) sur le moteur : espèce custom éphémère + instance figée
// (frozenStats à 5 stats — UNE seule Spéciale, comme tout Daemon —, moveset, objet tenu, pièces de l'Artisane des parents
// portées PAR-DESSUS les stats figées). JAMAIS persisté, JAMAIS au dex.
//
// Cycle de vie : buildFusion() enregistre l'espèce → à la fin du combat, unregisterCustomSpecies([speciesId]).
// Les 2 Daemons parents ne sont PAS mutés (l'instance fusionnée est neuve).

import { computeFusion, specialFusionForIds, recoloredMoveTypes, fusePieces, type FusionParent, type FusionResult } from "./fusionSpecies"
import { getSpecies, registerCustomSpecies, unregisterCustomSpecies } from "./species"
import { officialFusionForParents } from "./officialFusions"
import { MISSINGNO_SPRITE } from "./fusionSprite"
import { getFusionSpriteFromMemory } from "./fusionSpriteRegistry"
import { createMonInstance } from "../battle/factory"
import { fullStats } from "../battle/stats"
import type { MonInstance, SpeciesData, StatKey } from "../battle/types"
import { getMove } from "./moves"
import { sanitizePiece } from "./artisane"

/** Stats GÉNÉTIQUES du parent : ses stats finales SANS AUCUNE pièce de l'Artisane (ni PV, ni autre, ni drapeau de tirage).
 *  (Sartay, 18/11/2026 — « fusion = comme sur le Daemon ».) Remplace l'ancien parentStatsWithSignature (10/09), qui fondait la
 *  pièce dans les stats du parent à sa VALEUR ESPÉRÉE (pct × précision) : l'effet était dilué par les poids génétiques (+40 %
 *  donnait +15 à +27 %), la pièce pouvait faire baisser une autre stat, changer le TYPE ou les quatre attaques de la fusion, et
 *  l'Esquive ne passait jamais. Désormais la pièce n'entre PAS dans la génétique : la fusion la PORTE (buildFusion), avec son
 *  pourcentage entier et sa précision, tirée à chaque tour comme sur le Daemon seul (l'exploit « +40 % permanent » n'existe donc
 *  plus : la précision est rejouée à chaque tour). Calcul sur une COPIE : l'instance du parent n'est jamais touchée. */
function parentGeneticStats(inst: MonInstance, sp: SpeciesData): Record<StatKey, number> {
    return { ...fullStats({ ...inst, signatureItem: undefined, signatureItem2: undefined, sigActive: undefined, sigActive2: undefined }, sp) }
}

/** FusionParent depuis une instance réelle : stats FINALES (via fullStats) SANS pièce, types, moves actuels, objet tenu, et la
 *  pièce de l'Artisane à part (bornée, I4 — c'est celle que le sac a reposée sur l'instance, donc déjà effective). */
export function fusionParentFromInstance(inst: MonInstance): FusionParent {
    const sp = getSpecies(inst.speciesId)
    if (!sp) throw new Error(`Espèce inconnue: ${inst.speciesId}`)
    const piece = sanitizePiece(inst.signatureItem)
    return {
        name: sp.name,
        types: sp.types,
        stats: parentGeneticStats(inst, sp),
        level: inst.level,
        moves: inst.moves.map((m) => m.moveId),
        heldItem: inst.heldItem,
        speciesId: inst.speciesId, // FUSIONS SPÉCIALES + synergies (panthères/mimimoy/merorem×tonytony)
        shiny: inst.shiny,         // 2 parents shiny → génétique 0,8/0,6 + fusion dorée
        ...(piece ? { piece } : {}), // ARTISANE : portée par la fusion, jamais dans la génétique
    }
}

/** id d'espèce éphémère (déterministe sur la paire de parents — l'ordre = tête/dominant en 1er). */
export function fusionSpeciesId(a: MonInstance, b: MonInstance): string {
    return `fusion_${a.uid}_${b.uid}`
}

/** Fige les stats du fusionné : une SEULE Spéciale (spc), comme tout Daemon Gen-1 (offense ET défense spé).
 *  On ne pose PAS frozenSpd → le moteur retombe sur spc en défense spé (frozenSpd reste réservé à Ukognofy). */
export function applyFusionStats(inst: MonInstance, f: FusionResult): void {
    inst.frozenStats = { hp: f.stats.hp, atk: f.stats.atk, def: f.stats.def, spe: f.stats.spe, spc: f.stats.spc }
    inst.currentHp = f.stats.hp
}

/** SpeciesData ÉPHÉMÈRE d'une fusion. baseStats.spc = la Spéciale unique (le COMBAT lit frozenStats).
 *  Masquée du dex. `nameOverride` = nom figé (ex. les 21 noms de la Ligue de Fusion) sinon le portmanteau auto. */
function buildFusionSpecies(id: string, f: FusionResult, sprite: string, parentSpeciesIds: [string, string], nameOverride?: string, movesOverride?: string[]): SpeciesData {
    // TAUX DE CAPTURE ∝ 1/BST : la Fusio-Ball (non garantie) est redoutable sur une fusion FAIBLE (BST bas → catchRate
    //   haut), ardue sur une fusion très PUISSANTE (BST énorme → catchRate ~3). Clamp 3..60. (BST sur 5 stats.)
    const bst = f.stats.hp + f.stats.atk + f.stats.def + f.stats.spe + f.stats.spc
    const catchRate = Math.max(3, Math.min(60, Math.round((1500 - bst) / 30)))
    return {
        id, dexNo: -1, name: nameOverride ?? f.name, types: f.types,
        baseStats: { hp: f.stats.hp, atk: f.stats.atk, def: f.stats.def, spe: f.stats.spe, spc: f.stats.spc },
        learnset: (movesOverride ?? f.moves).map((moveId) => ({ level: 1, moveId })),
        // baseExp ∝ BST, PLAFONNÉ à 250 (≈ un final costaud) : sert au REVERSEMENT d'XP aux parents en Ligue de Fusion
        //   (rawXp dans awardExp). Le cap évite qu'une fusion-boss (BST énorme, ex. Ukognofy 1710) ne donne une XP
        //   délirante. N'affecte pas le fusionné éphémère lui-même (expMult=0 en combat de fusion → 0 level-up réel).
        catchRate, baseExp: Math.min(250, Math.max(1, Math.round(bst * 0.4))), rarity: "RARE",
        description: `Fusion éphémère de ${f.parents[0]} et ${f.parents[1]}.`,
        sprite, fusionParents: parentSpeciesIds, hiddenUntilCaught: true,
    }
}

export interface BuiltFusion { instance: MonInstance; speciesId: string; result: FusionResult }

/** Construit le Daemon FUSIONNÉ de A (tête/dominant) et B : enregistre l'espèce éphémère + fabrique l'instance de
 *  combat figée (frozenStats à 5 stats — Spéciale unique —, moveset, objet tenu). À DÉTRUIRE après le combat via
 *  disposeFusion(speciesId). Les 2 parents ne sont pas touchés. */
export function buildFusion(a: MonInstance, b: MonInstance, opts?: { name?: string; moves?: string[]; sprite?: string }): BuiltFusion {
    const pa = fusionParentFromInstance(a), pb = fusionParentFromInstance(b)
    const result = computeFusion(pa, pb)
    const id = fusionSpeciesId(a, b)
    // Fusion JOUEUR (aucun override curé) : reconnaît une fusion OFFICIELLE (même paire de parents, ordre indifférent)
    //   → reprend son NOM + SPRITE dédiés. Sinon le sprite = MissingNo (JAMAIS celui d'un parent). Les fusions curées
    //   (Ligue/boss/épreuve) passent leurs opts → la reconnaissance est court-circuitée.
    const official = opts?.name ? null : officialFusionForParents(a.speciesId, b.speciesId)
    const name = opts?.name ?? official?.name
    // Ordre de résolution (invariant) : opts curé → officiel → sprite GÉNÉRÉ en cache mémoire (repli SYNCHRONE,
    //   aucun réseau : le combat ne bloque jamais) → MissingNo. Le registre est chauffé par le hook/prefetch client.
    const sprite = opts?.sprite ?? official?.sprite ?? getFusionSpriteFromMemory(a.speciesId, b.speciesId) ?? MISSINGNO_SPRITE
    // moveset : dérivé du moteur (fusions du joueur) OU curé à la main (opts.moves — les fusions de la Ligue).
    const moves = opts?.moves ?? result.moves
    const species = buildFusionSpecies(id, result, sprite, [a.speciesId, b.speciesId], name, opts?.moves)
    registerCustomSpecies([species])
    const instance = createMonInstance(id, result.level, { moveIds: [...moves], owned: false })
    applyFusionStats(instance, result)
    if (a.shiny && b.shiny) instance.shiny = true // ✨ FUSION DORÉE : 2 parents shiny → résultat shiny (+ génétique 0,8/0,6 déjà appliquée)
    // TRANSMUTATION : les attaques converties dans le type de la fusion (cf. transmutedMoveTypes). Lu par le moteur.
    //   Moveset CURÉ (opts.moves — fusions de Ligue/boss) : la provenance parentale n'a plus de sens, donc on
    //   convertit la 1re attaque OFFENSIVE de la liste curée. Sans ça, une fusion à type FORCÉ dotée d'un moveset
    //   choisi à la main (ex. le Cendrecerf d'ACE) se retrouverait SANS le moindre STAB.
    const special = specialFusionForIds(a.speciesId, b.speciesId)
    const forcedType = special?.forcedType
    const curedTypes: Record<string, string> = {}
    if (opts?.moves && forcedType) {
        if (special?.transmuteAll) {
            // TRANSMUTATION TOTALE : toutes les offensives du moveset curé passent dans le type de la fusion.
            for (const m of moves) if ((getMove(m)?.power ?? 0) > 0 && getMove(m)?.type !== forcedType) curedTypes[m] = forcedType
        } else {
            const lead = moves.find((m) => (getMove(m)?.power ?? 0) > 0 && getMove(m)?.type !== forcedType)
            if (lead) curedTypes[lead] = forcedType
        }
    }
    // La RECOLORATION s'applique dans les deux cas : une attaque signature garde son type quelle que soit
    //   la provenance du moveset (curé pour ACE, dérivé pour la fusion d'un joueur).
    const moveTypes = { ...(opts?.moves ? curedTypes : result.moveTypes), ...recoloredMoveTypes(moves, special) }
    if (Object.keys(moveTypes).length) instance.moveTypeOverride = { ...moveTypes } as MonInstance["moveTypeOverride"]
    instance.fusionParents = [a.uid, b.uid] // Ligue Fusion : à la fin du combat, chaque parent reçoit la moitié de l'XP du fusionné
    // Objets tenus : le fusionné hérite des 2 objets de ses parents (heldItem + heldItem2). Les helpers de
    //   data/heldItems.ts COMBINENT les 2 effets (le moteur lit ces helpers → aucune touche à engine.ts).
    if (result.heldItems[0]) instance.heldItem = result.heldItems[0]
    if (result.heldItems[1]) instance.heldItem2 = result.heldItems[1]
    // PIÈCES DE L'ARTISANE (Sartay, 18/11/2026 — « fusion = comme sur le Daemon ») : le fusionné PORTE la pièce de chacun de ses
    //   parents, telle quelle (pourcentage entier, précision effective), tirée à chaque tour par le moteur, Esquive comprise.
    //   signatureItem = celle de A, sinon celle de B ; signatureItem2 = celle de B quand A en a une. Les stats figées restent
    //   GÉNÉTIQUES (sans pièce, I2) : fullStats applique les pièces par-dessus. Fusions curées (Ligue, boss, épreuve) : parents
    //   sans pièce → rien n'est posé, instance identique à avant.
    const [p1, p2] = fusePieces(pa, pb)
    if (p1) {
        instance.signatureItem = p1
        if (p2) instance.signatureItem2 = p2
        instance.currentHp = fullStats(instance, species).hp // PV max RÉEL (pièce PV comprise) : la fusion entre à PV pleins
    }
    return { instance, speciesId: id, result }
}

/** DÉ-FUSION : retire l'espèce éphémère du registre custom (à appeler à la fin du combat, dans un finally). */
export function disposeFusion(speciesId: string): void {
    unregisterCustomSpecies([speciesId])
}
