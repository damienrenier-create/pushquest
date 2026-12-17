import { describe, expect, it } from "vitest"
import { FUN_INVITE_CODE, PERSONAL_INVITE_PREFIX, isFunInviteLink, isPersonalInviteLink } from "./inviteLinks"
import { PERSONAL_INVITES, personalInviteOf } from "./personal"

describe("Liens d'inscription personnels", () => {
    it("le lien d'Emilie : mode fun, son prénom, offert par le Père Noël", () => {
        const code = Object.keys(PERSONAL_INVITES).find((k) => PERSONAL_INVITES[k].firstName === "Emilie")!
        expect(code).toMatch(/^nexus-perso-emilie-[a-z0-9]{5}$/)
        expect(personalInviteOf(code)).toEqual({ firstName: "Emilie", host: "Le Père Noël" })
        expect(isPersonalInviteLink(code)).toBe(true)
        expect(isFunInviteLink(code)).toBe(true)
    })

    it("le lien de Cassandra : mode fun, son prénom, offert par le Père Noël, distinct de celui d'Emilie", () => {
        const code = Object.keys(PERSONAL_INVITES).find((k) => PERSONAL_INVITES[k].firstName === "Cassandra")!
        expect(code).toMatch(/^nexus-perso-cassandra-[a-z0-9]{5}$/)
        expect(personalInviteOf(code)).toEqual({ firstName: "Cassandra", host: "Le Père Noël" })
        expect(isFunInviteLink(code)).toBe(true)
        expect(personalInviteOf("nexus-perso-cassandra")).toBeNull()
    })

    it("tous les liens personnels ont le préfixe (la page d'inscription et le carrousel s'y fient)", () => {
        for (const code of Object.keys(PERSONAL_INVITES)) expect(code.startsWith(PERSONAL_INVITE_PREFIX)).toBe(true)
    })

    it("un code inconnu, mal recopié ou d'un autre type ne vaut rien", () => {
        expect(personalInviteOf("nexus-perso-emilie")).toBeNull()
        expect(personalInviteOf("nexus-perso-constructor")).toBeNull()
        expect(personalInviteOf("nexus-perso-__proto__")).toBeNull()
        expect(personalInviteOf(FUN_INVITE_CODE)).toBeNull()
        expect(personalInviteOf(undefined)).toBeNull()
        expect(personalInviteOf(42)).toBeNull()
    })

    it("liens fun : le lien partagé et les liens personnels, pas le lien invité classique", () => {
        expect(isFunInviteLink(FUN_INVITE_CODE)).toBe(true)
        expect(isFunInviteLink("nexus-ami-2026")).toBe(false)
        expect(isFunInviteLink("")).toBe(false)
        expect(isFunInviteLink(null)).toBe(false)
        expect(isPersonalInviteLink(PERSONAL_INVITE_PREFIX)).toBe(false)
    })
})
