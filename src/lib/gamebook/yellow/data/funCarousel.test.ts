import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { isFunInviteLink } from "@/lib/invites/inviteLinks"

describe("joueurs fun : pas de carrousel PushQuest (Sartay 19/10/2026)", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "src/components/DailyDiscoveryCarousel.tsx"), "utf8")
    it("rien sur la page d'inscription du lien fun (ou d'un lien personnel), rien pour un compte fun", () => {
        expect(src).toContain("isFunInviteLink(new URLSearchParams(window.location.search).get(\"invite\"))")
        expect(src).toContain("me?.gameMode !== \"fun\"")
        expect(src).toContain("if (isFunSignupPage()) return;")
        // Le test partagé reconnaît bien le lien fun et les liens personnels (17/12/2026).
        expect(isFunInviteLink("nexus-fun-2026")).toBe(true)
        expect(isFunInviteLink("nexus-perso-emilie-us6nu")).toBe(true)
        expect(isFunInviteLink("nexus-ami-2026")).toBe(false)
    })
    it("le même code que la page d'inscription", () => {
        const reg = fs.readFileSync(path.join(process.cwd(), "src/app/register/page.tsx"), "utf8")
        expect(reg).toContain("const isFunInvite = isFunInviteLink(invite)")
    })
    it("le profil n'est lu que si un carrousel est en attente", () => {
        expect(src.indexOf("if (!hasPendingCarousel()) return;")).toBeLessThan(src.indexOf("fetch(\"/api/user/me\")"))
    })
})
