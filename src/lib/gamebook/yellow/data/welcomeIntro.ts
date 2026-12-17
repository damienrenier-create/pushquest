// Nexus Jaune Éclair — intro COURTE d'un LIEN PERSONNEL (src/lib/invites/personal.ts), jouée par IntroCinematic.
//
// Sartay, 17/12/2026 : accès fun offert à une collègue (Emilie) « avec une intro un peu personnalisée », puis « faudra
//   taffer l'introduction et l'améliorer parce qu'elle est un peu longue ».
// Elle reprend en 5 + 2 répliques l'essentiel de l'intro fun (SCRIPT_FUN + outroFun d'IntroCinematic) ET du discours
//   des hauts faits qui la suit d'habitude (YellowDevClient ne le rejoue pas pour un lien personnel).
// Mode fun : aucun mot de muscu (garde-fou funWording.test.ts + welcomeIntro.test.ts).

export type IntroWelcome = {
    /** Le prénom dit dans l'intro. */
    firstName: string
    /** Qui offre l'accès. */
    host: string
}

export type IntroLine = { speaker: string; sprite: string; fallback: string; text: string }

const npc = (id: string) => `/yellow/sprites/npc/${id}.png`
const FSM = { speaker: "MONSTRE SPAGHETTI", sprite: npc("fsm_divine_form"), fallback: "🍝" }
const PRIEST = { speaker: "GRAND PRÊTRE", sprite: npc("high_priest"), fallback: "⛪" }

/** Avant le choix du starter. */
export function welcomeScript({ firstName, host }: IntroWelcome): IntroLine[] {
    return [
        { ...FSM, speaker: "???", text: `✦ ${firstName.toUpperCase()} ! Oui, toi. ${host} M'a soufflé ton nom… et t'offre un passage vers Mon royaume. ✦` },
        { ...FSM, text: "Mon Appendice Nouilleux se referme sur toi… Bienvenue au NEXUS JAUNE ÉCLAIR ! *SLOURP* ✦" },
        { ...PRIEST, text: "Ici vivent les DAEMONS. Ils surgissent des hautes herbes… et ce ne sont pas les mêmes selon l'HEURE et le JOUR." },
        { ...PRIEST, text: "Ta quête : EXPLORER, CAPTURER des Daemons et décrocher des HAUTS FAITS. Décroche-les avant les autres : l'OR rapporte plus de points !" },
        { ...FSM, text: "✦ Mais nul n'avance seul. Choisis ton premier Daemon — avec sagesse, ou à l'instinct. ✦" },
    ]
}

/** Après le choix du starter (`starterName` = nom de l'espèce choisie). */
export function welcomeOutro({ firstName }: IntroWelcome, starterName: string): IntroLine[] {
    return [
        { ...FSM, text: `${starterName} ! Excellent choix. Garde-le en vie : plus il sera costaud le jour où il tombera pour la première fois, plus tu gagneras de points.` },
        { ...FSM, text: `Tes trophées t'attendent au menu START → 🏆 PALMARÈS. Va, ${firstName}, et amuse-toi bien ! ✦` },
    ]
}
