import { NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { hash } from "bcryptjs"
import { personalInviteOf } from "@/lib/invites/personal"

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
    console.log("[DB_URL_SCHEME]", (process.env.DATABASE_URL || "").split(":")[0]);
    console.log("[DIRECT_URL_SCHEME]", (process.env.DIRECT_URL || "").split(":")[0]);
    try {
        const { email, code, nickname, promoCode, invite, parrain, mode } = await req.json()

        // Compte INVITÉ/AMI : créé via le lien /register?invite=<code>. Joue au
        // Chapitre 2 mais reste hors-concours (cf. isGuest). Code partagé par Sartay.
        const GUEST_INVITE_CODE = process.env.GUEST_INVITE_CODE || "nexus-ami-2026"
        // Lien "AMIS SIMPLIFIÉ" : /register?invite=nexus-fun-2026. Compte invité en mode "fun" FORCÉ
        //   (10 000⚡ + 10 Nexus-Ball au départ, reps encodés simplement) → interface muscu allégée. Sert à
        //   amener des potes sans la barrière muscu. N'affecte PAS le lien invité classique ci-dessus.
        const FUN_INVITE_CODE = process.env.FUN_INVITE_CODE || "nexus-fun-2026"
        // LIEN PERSONNEL (src/lib/invites/personal.ts, ex. Emilie) : tout pareil que le lien fun, mais pour UNE personne
        //   (une seule inscription) et avec une intro à son prénom dans le Nexus.
        const personal = personalInviteOf(invite)
        const isFunInvite = typeof invite === "string" && (invite === FUN_INVITE_CODE || personal !== null)

        // PARRAINAGE : /register?parrain=<pseudo> → le pseudo identifie le PARRAIN. Le filleul est un compte invité.
        let sponsorId: string | null = null
        if (typeof parrain === "string" && parrain.trim()) {
            const sponsor = await prisma.user.findFirst({ where: { nickname: { equals: parrain.trim(), mode: "insensitive" } }, select: { id: true } })
            sponsorId = sponsor?.id ?? null
        }
        const isGuest = (typeof invite === "string" && invite === GUEST_INVITE_CODE) || isFunInvite || sponsorId !== null

        // MODE de jeu Nexus. Lien "fun" → "fun" FORCÉ (on ignore le sélecteur). Sinon, mode choisi à
        //   l'inscription : "normal" (reps) / "easy" (2×3000) / "debutant" (6×1000).
        const gameMode = isFunInvite
            ? "fun"
            : (typeof mode === "string" && ["normal", "easy", "debutant"].includes(mode) ? mode : "normal")

        if (!email || !code || !nickname) {
            return NextResponse.json(
                { message: "Tous les champs sont requis." },
                { status: 400 }
            )
        }

        if (code.length < 3) {
            return NextResponse.json(
                { message: "Le code doit faire au moins 3 caractères." },
                { status: 400 }
            )
        }

        // Lien personnel déjà utilisé : refusé avant toute autre vérification (aucun compte créé).
        if (personal) {
            const used = await prisma.personalInviteUse.findUnique({ where: { code: invite }, select: { code: true } })
            if (used) {
                return NextResponse.json(
                    { message: "Ce lien a déjà servi. Si c'est toi, connecte-toi avec ton pseudo et ton code." },
                    { status: 400 }
                )
            }
        }

        // Check if user exists by email
        const existingEmail = await prisma.user.findUnique({
            where: { email },
        })

        if (existingEmail) {
            return NextResponse.json(
                { message: "Un utilisateur avec cet email existe déjà." },
                { status: 400 }
            )
        }

        // Check if user exists by nickname
        const existingNickname = await prisma.user.findFirst({
            where: { nickname },
        })

        if (existingNickname) {
            return NextResponse.json(
                { message: "Ce pseudo est déjà pris." },
                { status: 400 }
            )
        }

        const onboardingStartedAt = new Date();

        const user = await prisma.user.create({
            data: {
                email,
                password: code, // On stocke en clair car c'est un "code" volontairement faible par design
                nickname,
                onboardingStartedAt,
                isGuest,
                sponsorId,
                gameMode,
            },
            select: {
                id: true,
                email: true,
                nickname: true,
            }
        })

        // Le compte est créé exactement comme avant ; on note ensuite quel lien personnel il a utilisé. Si cette note
        //   échoue (lien utilisé au même instant), le compte reste un compte fun normal, avec l'intro de tout le monde.
        if (personal) {
            try {
                await prisma.personalInviteUse.create({ data: { code: invite, userId: user.id } })
            } catch (e) {
                console.error("[personal-invite] utilisation non notée", e)
            }
        }

        return NextResponse.json({ user, message: "Utilisateur créé avec succès" }, { status: 201 })
    } catch (error) {
        console.error(error)
        return NextResponse.json(
            { message: "Une erreur est survenue lors de l'inscription." },
            { status: 500 }
        )
    }
}
