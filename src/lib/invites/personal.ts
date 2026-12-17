// Liens d'inscription PERSONNELS : un accès fun offert à une personne précise, avec une intro à son prénom.
//
// Sartay, 17/12/2026 : « je vais "offrir" le jeu à une collègue : Emilie. j'aimerai lui créer un accès fun personnalisé.
//   c'est tout pareil qu'un accès fun mais juste pour elle avec une intro un peu personnalisée ! »
//
// Fonctionnement :
//   - /register?invite=<code> avec un code de cette liste → compte invité en mode fun (comme nexus-fun-2026) ;
//   - le lien ne sert qu'UNE fois : la table PersonalInviteUse retient le compte créé avec ;
//   - le Nexus lit cette ligne et joue l'intro courte au prénom (IntroCinematic, prop `welcome`).
// Module SERVEUR seulement : le navigateur ne reçoit jamais la liste (GET /api/invite/personal répond pour un seul code).

import { PERSONAL_INVITE_PREFIX } from "./inviteLinks"

export type PersonalInvite = {
    /** Le prénom dit dans l'intro. */
    firstName: string
    /** Qui offre l'accès, tel qu'on le dit à la personne (début de phrase : « Le Père Noël t'offre une place… »). */
    host: string
}

// Sartay, 17/12/2026 : « Emilie et cassandra ne savent pas qui est sartay. parle plutot du père Noel. »
const SANTA = "Le Père Noël"

export const PERSONAL_INVITES: Record<string, PersonalInvite> = {
    "nexus-perso-emilie-us6nu": { firstName: "Emilie", host: SANTA },
    // Sartay, 17/12/2026 : « crée un seconde QR code pour cassandra »
    "nexus-perso-cassandra-7tp9y": { firstName: "Cassandra", host: SANTA },
}

export function personalInviteOf(code: unknown): PersonalInvite | null {
    if (typeof code !== "string" || !code.startsWith(PERSONAL_INVITE_PREFIX)) return null
    return Object.prototype.hasOwnProperty.call(PERSONAL_INVITES, code) ? PERSONAL_INVITES[code] : null
}
