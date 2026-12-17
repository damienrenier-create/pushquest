// Liens d'inscription qui mènent au MODE FUN (aucun texte de muscu, aucun carrousel PushQuest).
// Module sans secret ni prénom : il peut être importé côté navigateur (page d'inscription, carrousels).

/** Lien « amis simplifié » partagé (/register?invite=nexus-fun-2026). Le serveur peut le surcharger par FUN_INVITE_CODE. */
export const FUN_INVITE_CODE = "nexus-fun-2026"

/** Liens PERSONNELS (src/lib/invites/personal.ts) : tous commencent ainsi. */
export const PERSONAL_INVITE_PREFIX = "nexus-perso-"

/** Le code a-t-il la forme d'un lien personnel ? (Seul le serveur sait s'il existe vraiment.) */
export function isPersonalInviteLink(code: string | null | undefined): boolean {
    return typeof code === "string" && code.startsWith(PERSONAL_INVITE_PREFIX) && code.length > PERSONAL_INVITE_PREFIX.length
}

/** Lien fun partagé ou lien personnel : l'inscription se fait en mode fun, sans sélecteur de mode. */
export function isFunInviteLink(code: string | null | undefined): boolean {
    return code === FUN_INVITE_CODE || isPersonalInviteLink(code)
}
