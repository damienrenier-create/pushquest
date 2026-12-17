import { NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { personalInviteOf } from "@/lib/invites/personal"

export const dynamic = "force-dynamic"

/**
 * GET /api/invite/personal?code=<code> — pour la page d'inscription d'un lien personnel (src/lib/invites/personal.ts) :
 * le prénom à accueillir, qui offre l'accès, et si le lien a déjà servi. Rien pour un code inconnu (404).
 */
export async function GET(req: Request) {
    const code = new URL(req.url).searchParams.get("code")
    const invite = personalInviteOf(code)
    if (!invite || !code) return NextResponse.json({ message: "Lien inconnu." }, { status: 404 })
    const used = await prisma.personalInviteUse.findUnique({ where: { code }, select: { code: true } })
    return NextResponse.json({ firstName: invite.firstName, host: invite.host, used: !!used })
}
