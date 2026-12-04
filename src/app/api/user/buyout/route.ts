import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { getTodayISO } from "@/lib/challenge";
import { BUYOUT_PRICE_EUR, buyoutPriceEur, isGreenFriday } from "@/lib/buyout/price";

/**
 * Buy-out : arrête les amendes à partir d'aujourd'hui ; le prix va dans la cagnotte (PotEvent BUYOUT).
 * Prix du jour : src/lib/buyout/price.ts (Green Friday du 04/12/2026 : 5 € au lieu de 50 €).
 */

/** Le prix du jour et si ce joueur peut encore payer (message du Dieu Spaghetti, page profil). */
export async function GET() {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
        return NextResponse.json({ message: "Non autorisé" }, { status: 401 });
    }
    const user = await (prisma.user as any).findUnique({
        where: { id: session.user.id },
        select: { buyoutPaid: true, isGuest: true, gameMode: true }
    });
    const today = getTodayISO();
    return NextResponse.json({
        buyoutPaid: !!user?.buyoutPaid,
        priceEur: buyoutPriceEur(today),
        regularPriceEur: BUYOUT_PRICE_EUR,
        greenFriday: isGreenFriday(today),
        // Les invités n'ont pas d'amendes ; les funs ne voient jamais cette partie de l'appli.
        eligible: !!user && !user.buyoutPaid && !user.isGuest && user.gameMode !== "fun",
    });
}

export async function POST(req: Request) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ message: "Non autorisé" }, { status: 401 });
        }

        const userId = session.user.id;
        const today = getTodayISO();
        const priceEur = buyoutPriceEur(today);

        // Le prix affiché au joueur doit être celui du jour (page ouverte avant minuit, Green Friday fini entre-temps).
        const body = await req.json().catch(() => ({}));
        const expected = typeof body?.expectedPriceEur === "number" ? body.expectedPriceEur : null;
        if (expected !== null && expected !== priceEur) {
            const message = priceEur === BUYOUT_PRICE_EUR
                ? `Le Green Friday est terminé : le buy-out est repassé à ${BUYOUT_PRICE_EUR} €.`
                : `Le prix du buy-out a changé : ${priceEur} € aujourd'hui.`;
            return NextResponse.json({ message, priceEur }, { status: 409 });
        }

        // Une seule fois, même avec deux clics simultanés : la mise à jour ne passe que si le buy-out n'est pas encore payé.
        const paid = await (prisma as any).$transaction(async (tx: any) => {
            const { count } = await tx.user.updateMany({
                where: { id: userId, buyoutPaid: false },
                data: { buyoutPaid: true, buyoutPaidAt: new Date() }
            });
            if (count !== 1) return false;
            await tx.potEvent.create({
                data: { type: "BUYOUT", amountEur: priceEur, userId, date: today }
            });
            return true;
        });

        if (!paid) {
            return NextResponse.json({ message: "Buyout déjà payé" }, { status: 400 });
        }

        console.log(`[buyout] ${userId} ${priceEur} € le ${today}`);
        return NextResponse.json({ message: "Buyout effectué avec succès", priceEur });
    } catch (error) {
        console.error("Buyout Error:", error);
        return NextResponse.json({ message: "Erreur serveur" }, { status: 500 });
    }
}
