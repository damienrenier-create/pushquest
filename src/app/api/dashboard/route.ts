import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import {
    getTodayISO,
    formatDateISO,
    getDatesInRangeToToday,
    getRequiredRepsForDate,
    getDailyTargetForUserOnDate,
    getFineAmountForMonth,
    FINE_START_DATE,
    isLastDayOfMonth,
    is12thOfMonth,
    isClock300Window,
    clock300CanonicalDate,
    getAllowedEncodingDates
} from "@/lib/challenge";
import { SPECIAL_DAYS } from "@/config/specialDays";
import { initBadges, getUserSummaries } from "@/lib/badges";
import { BADGE_DEFINITIONS } from "@/config/badges";
import { calculateAllUsersXP } from "@/lib/xp";
import { getXPForReward } from "@/lib/rewards";
import { getCompetitiveDangerList } from "@/lib/competitive-danger";
import { GIFT_RECIPIENT_ID, GIFT_ACTIVE } from "@/lib/gift";
import { setEffort } from "@/lib/quota";
import { quotaTotalWithWheel, wheelBonusReps } from "@/lib/advent/wheel";
import { loadWheelEffects } from "@/lib/advent/wheelStore";
import { SPRINT_DATES, SPRINT_EUR_PER_DAY, SPRINT_MAX_EUR, sprintBannerVisible, sprintFor } from "@/lib/sprint/finalSprint";
import { CANONIZED_CUSTOM_SPRITES } from "@/lib/gamebook/yellow/create/customSpecies";
import { auditSaveVisuals, generatedReadyIds } from "@/lib/gamebook/yellow/data/visualAudit";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
    try {
        const session = await getServerSession(authOptions);
        if (!session?.user?.id) {
            return NextResponse.json({ message: "Non autorisé" }, { status: 401 });
        }

        const { searchParams } = new URL(req.url);
        const selectedDate = searchParams.get("date") || getTodayISO();
        const today = getTodayISO();
        // DÉFI DE L'HORLOGE : le 12 du mois, encodable tant qu'il est dans la fenêtre d'encodage (4 jours) → le
        // défi reste VISIBLE + encodable du 12 au 15, plus seulement le 12 (fini « pas vu passer »). null hors fenêtre.
        const clockDate = getAllowedEncodingDates().find(d => is12thOfMonth(d)) ?? null;
        // DÉFI DE SALLY (dernier jour du mois) : même logique — visible + encodable tant que le dernier jour est
        // dans la fenêtre d'encodage (4 jours), plus seulement le jour J. null hors fenêtre.
        const sallyDate = getAllowedEncodingDates().find(d => isLastDayOfMonth(d)) ?? null;

        // ALERTE SPRITES (ADMIN/Sartay uniquement) : lignées CRÉÉES par les joueurs mais PAS ENCORE canonisées
        // (= sprite placeholder MISSINGNO à générer). Surfacé sur le dashboard → Sartay est prévenu au plus tôt
        //   (il ouvre le dashboard chaque jour pour ses reps). La requête cross-joueurs ne tourne QUE pour un admin.
        let spriteAlerts: { nickname: string; name: string; baseId: string; kind?: "audit" }[] = [];
        if ((session.user as any).isAdmin) {
            const slugCustom = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "").slice(0, 16) || "daemon";
            const gbRows = await (prisma as any).gamebookProgress.findMany({ where: { chapterId: "yellow" }, select: { flags: true, user: { select: { nickname: true } } } });
            for (const r of gbRows) {
                const customs = ((r.flags?.customDaemons) ?? []) as Array<{ ownerId: string; spec: { name?: string } }>;
                for (const c of customs) {
                    const baseId = `custom_${slugCustom(c.ownerId)}_${slugCustom(c.spec?.name ?? "")}`;
                    if (!CANONIZED_CUSTOM_SPRITES[baseId]) spriteAlerts.push({ nickname: r.user?.nickname ?? "?", name: c.spec?.name ?? "?", baseId });
                }
            }
            // GARDE-FOU « PLUS JAMAIS DE MISSINGNO » (22/10/2026, après Caros) : TOUT Daemon possédé (équipe + PC, tous les
            //   mondes) dont l'espèce est introuvable ou sans vrai sprite (un sprite généré prêt compte) → alerte ici.
            try {
                const readyRows = await (prisma as any).fusionSprite.findMany({ where: { status: "READY" }, select: { pairKey: true } });
                const ready = generatedReadyIds(readyRows.map((x: { pairKey: string }) => x.pairKey));
                for (const r of gbRows) {
                    for (const p of auditSaveVisuals(r.flags, ready)) {
                        spriteAlerts.push({ nickname: r.user?.nickname ?? "?", name: `${p.name} : ${p.reason} (${p.where})`, baseId: `${p.speciesId}|${p.where}|${r.user?.nickname ?? "?"}`, kind: "audit" });
                    }
                }
            } catch (e) { console.error("Audit sprites:", e); }
        }
        const userId = session.user.id;
        const league = (session.user as any).league || "POMPES";

        // --- 0. Init Badges (Ensures DB matches config) ---
        await initBadges();

        // --- 1. Global Cleanup (A15) ---
        // Force-delete any unpaid fines before the new start date for ALL users
        try {
            await (prisma as any).fineRecord.deleteMany({
                where: {
                    date: { lt: FINE_START_DATE },
                    status: 'unpaid'
                }
            });
        } catch (e) {
            console.error("Cleanup Error:", e);
        }

        // --- 1. Fetch data for last 30 days (personal + group) ---
        const d30 = new Date();
        d30.setDate(d30.getDate() - 29);
        const startDate30 = formatDateISO(d30);

        const allUsers = (await (prisma.user as any).findMany({
            where: {
                nickname: { not: 'modo' },
                league: league,
                isSystem: false, isGuest: false
            },
            select: {
                id: true,
                nickname: true,
                email: true,
                image: true,
                buyoutPaid: true,
                buyoutPaidAt: true,
                sets: true,
                fines: true,
                sallyUps: true,
                medicalCertificates: true,
                potEvents: true,
                xpAdjustments: true,
                league: true,
                onboardingStartedAt: true,
                createdAt: true
            }
        })) as any[];

        // --- 2. Fetch events and compute summaries early (for streaks and fines) ---
        const allTorchAndStealEvents = await (prisma as any).badgeEvent.findMany({
            where: { eventType: { in: ["STEAL", "TORCH_CLAIM"] } }
        });
        const sharedSummaries = getUserSummaries(allUsers, allTorchAndStealEvents);

        // Reps offertes à Milka (cadeau) — agrégées depuis tous les donneurs (sets avec offeredToUserId)
        const giftsToMilka = allUsers.flatMap((u: any) => (u.sets || []).filter((s: any) => s.offeredToUserId === GIFT_RECIPIENT_ID));

        // Roue du 13/12/2026 (calendrier de l'Avent) : un exercice qui « compte double » aide à boucler l'objectif de CE jour
        // (amende, série de jours). Un malus n'y change rien. Aucune requête avant le 13.
        const wheelEffects = await loadWheelEffects();

        // --- 3. Lazy Fine Calculation ---
        const fineDates = getDatesInRangeToToday(FINE_START_DATE).filter(d => d < today).slice(-7);

        for (const u of allUsers) {
            const summary = sharedSummaries.find(s => s.id === u.id);
            const uMaxSuccessStreak = summary?.maxSuccessStreak || 0;
            
            for (const d of fineDates) {
                const existingFine = u.fines?.find((f: any) => f.date === d);

                // --- Exemption Check ---
                let isExempt = d <= formatDateISO(new Date(u.createdAt));

                // Onboarding exemption: no fines before 21 consecutive successful days
                if (!isExempt && u.onboardingStartedAt && uMaxSuccessStreak < 21) {
                    isExempt = true;
                }

                if (!isExempt && u.buyoutPaid && u.buyoutPaidAt) {
                    const buyoutDay = formatDateISO(new Date(u.buyoutPaidAt));
                    if (buyoutDay <= d) isExempt = true;
                }

                if (!isExempt) {
                    const hasCert = u.medicalCertificates?.some((c: any) => d >= c.startDateISO && d <= c.endDateISO);
                    if (hasCert) isExempt = true;
                }

                // If exempt but has a fine, delete it
                if (isExempt) {
                    if (existingFine && existingFine.status === 'unpaid') {
                        try {
                            await (prisma as any).fineRecord.delete({ where: { id: existingFine.id } });
                            u.fines = u.fines.filter((f: any) => f.id !== existingFine.id);
                        } catch (e) { }
                    }
                    continue;
                }

                const req = getDailyTargetForUserOnDate(u, d);
                // Reps offertes à Milka : excluent les reps données par le donneur de SON quota,
                // et ajoutent (capé) les reps reçues au quota du bénéficiaire.
                const giftSetsForU = u.id === GIFT_RECIPIENT_ID ? giftsToMilka : [];
                const dayTotal = quotaTotalWithWheel(u.sets || [], giftSetsForU, d, req, wheelEffects.get(u.id));

                if (existingFine) {
                    // If fine exists but requirement met, delete it
                    if (dayTotal >= req && existingFine.status === 'unpaid') {
                        try {
                            await (prisma as any).fineRecord.delete({ where: { id: existingFine.id } });
                            u.fines = u.fines.filter((f: any) => f.id !== existingFine.id);
                        } catch (e) { }
                    }
                } else {
                    // No fine exists, but requirement NOT met, create it
                    if (dayTotal < req) {
                        try {
                            const newFine = await (prisma as any).fineRecord.create({
                                data: {
                                    userId: u.id,
                                    date: d,
                                    amountEur: getFineAmountForMonth(d)
                                }
                            });
                            if (!u.fines) u.fines = [];
                            u.fines.push(newFine);
                        } catch (e) { }
                    }
                }
            }
        }


        // Re-fetch current user after fines (or just use local state if lazy)
        let currentUser = allUsers.find(u => u.id === userId) as any;
        // INVITÉ : allUsers exclut isGuest=true (hors-concours), donc currentUser serait undefined
        // → la route crashait et son dashboard restait vide. On charge SON enregistrement À PART
        // (mêmes champs) pour afficher SES reps/quota, SANS l'injecter dans les boucles compétition
        // (amendes, XP, classement, pot) qui, elles, continuent d'ignorer les invités.
        if (!currentUser) {
            currentUser = await (prisma.user as any).findUnique({
                where: { id: userId },
                select: {
                    id: true, nickname: true, email: true, image: true, buyoutPaid: true,
                    buyoutPaidAt: true, sets: true, fines: true, sallyUps: true,
                    medicalCertificates: true, potEvents: true, xpAdjustments: true,
                    league: true, onboardingStartedAt: true, createdAt: true,
                },
            });
        }

        const allSprinterEvents = (prisma as any).badgeEvent ? await (prisma as any).badgeEvent.findMany({
            where: { badgeKey: { startsWith: 'sprinter_' }, eventType: 'UNIQUE_AWARDED' }
        }) : [];

        // --- 3. Dashboard Aggregation ---

        const leaderboard = allUsers.map(u => {
            const uSets = u.sets || [];
            const totalPushupsAllTime = uSets.filter((s: any) => s.exercise === "PUSHUP").reduce((sum: number, s: any) => sum + s.reps, 0);
            const totalPullupsAllTime = uSets.filter((s: any) => s.exercise === "PULLUP").reduce((sum: number, s: any) => sum + s.reps, 0);
            const totalSquatsAllTime = uSets.filter((s: any) => s.exercise === "SQUAT").reduce((sum: number, s: any) => sum + s.reps, 0);
            const totalPlanksAllTime = uSets.filter((s: any) => s.exercise === "PLANK").reduce((sum: number, s: any) => sum + s.reps, 0);
            const totalRepsAllTime = totalPushupsAllTime + totalPullupsAllTime + totalSquatsAllTime + Math.floor(totalPlanksAllTime / 5);

            const isInjured = u.medicalCertificates?.some((c: any) => today >= c.startDateISO && today <= c.endDateISO);
            const currentMedicalNote = u.medicalCertificates?.find((c: any) => today >= c.startDateISO && today <= c.endDateISO)?.note || null;
            const isVeteran = u.buyoutPaid;
            // SPRINT FINAL (17 → 31/12/2026, src/lib/sprint/finalSprint.ts) : chaque jour réussi efface 10 € de ce que le
            //   joueur doit (jamais sous 0 €). Ce qu'il doit (finesDueEur) et donc le total de la cagnotte baissent d'autant.
            const sprint = sprintFor(u, uSets, u.id === GIFT_RECIPIENT_ID ? giftsToMilka : [], u.fines || [], today);

            // --- ENRICHED METRICS FOR REGULARITY CYCLE ---
            const todayISO = today;
            const firstOfMonthISO = todayISO.substring(0, 8) + "01";
            const registrationDateISO = formatDateISO(new Date(u.createdAt));
            
            const datesGlobal = getDatesInRangeToToday(registrationDateISO).filter(d => d < todayISO);
            const datesMonth = datesGlobal.filter(d => d >= firstOfMonthISO);
            const dates30 = getDatesInRangeToToday(startDate30).filter(d => d < todayISO);

            const calculatePeriodStats = (dates: string[]) => {
                let complete = 0;
                let currentStreak = 0;
                let broken = false;
                for (let i = dates.length - 1; i >= 0; i--) {
                    const d = dates[i];
                    const req = getDailyTargetForUserOnDate(u, d);
                    const giftSetsForU = u.id === GIFT_RECIPIENT_ID ? giftsToMilka : [];
                    const dayTotal = quotaTotalWithWheel(uSets, giftSetsForU, d, req, wheelEffects.get(u.id));
                    const isExcused = isVeteran || (u.medicalCertificates?.some((c: any) => d >= c.startDateISO && d <= c.endDateISO));
                    const isComp = (dayTotal >= req) || isExcused;
                    
                    if (isComp) {
                        complete++;
                        if (!broken) currentStreak++;
                    } else {
                        broken = true;
                    }
                }
                return { 
                    rate: dates.length > 0 ? (complete / dates.length) * 100 : 0, 
                    streak: currentStreak 
                };
            };

            const globalStats = calculatePeriodStats(datesGlobal);
            const monthStats = calculatePeriodStats(datesMonth);
            const last30Stats = calculatePeriodStats(dates30);

            // Last Entry Timestamp
            const lastSet = [...uSets].sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
            const lastEntryAt = lastSet ? lastSet.createdAt : null;

            return {
                id: u.id,
                nickname: u.nickname,
                image: u.image,
                buyoutPaid: u.buyoutPaid,
                isInjured,
                isVeteran,
                currentMedicalNote,
                completionRate: last30Stats.rate,
                streakCurrent: last30Stats.streak,
                monthStats,
                globalStats,
                lastEntryAt,
                maxSingleSet: Math.max(0, ...uSets.map((s: any) => s.reps)),
                totalPerfectDays: uSets.filter((s: any) => {
                    const d = s.date;
                    const req = getDailyTargetForUserOnDate(u, d);
                    const giftSetsForU = u.id === GIFT_RECIPIENT_ID ? giftsToMilka : [];
                    return quotaTotalWithWheel(uSets, giftSetsForU, d, req, wheelEffects.get(u.id)) >= req;
                }).length, // Note: Simplified but accurate enough for badges
                totalPushupsAllTime,
                totalPullupsAllTime,
                totalSquatsAllTime,
                totalPlanksAllTime,
                totalRepsAllTime,
                maxSetPushups: Math.max(0, ...uSets.filter((s: any) => s.exercise === "PUSHUP").map((s: any) => s.reps)),
                sprinterCount: allSprinterEvents.filter((ev: any) => ev.toUserId === u.id).length,
                repsToday:
                    uSets.filter((s: any) => s.date === today && s.exercise !== "PLANK").reduce((sum: number, s: any) => sum + s.reps, 0) +
                    Math.floor(uSets.filter((s: any) => s.date === today && s.exercise === "PLANK").reduce((sum: number, s: any) => sum + s.reps, 0) / 5),
                finesDueEur: sprint.dueEur, // amendes non payées − ce que le Sprint final a effacé
                sprintErasedEur: sprint.erasedEur,
                finesPaidEur: (u.fines || []).filter((f: any) => f.status === "paid").reduce((sum: number, f: any) => sum + f.amountEur, 0),
                potEventsEur: (u.potEvents || []).reduce((sum: number, e: any) => sum + e.amountEur, 0),
                league: (u as any).league,
                sets: uSets
            };
        }).sort((a, b) => b.completionRate - a.completionRate || b.streakCurrent - a.streakCurrent || b.totalRepsAllTime - a.totalRepsAllTime);

        // Records (Enhanced Tie-break: Reps > User Total Exo > Date)
        const periods = [
            { id: "day", filter: (s: any) => s.date === today },
            { id: "week", filter: (s: any) => s.date >= formatDateISO(new Date(Date.now() - 6 * 86400000)) },
            { id: "month", filter: (s: any) => s.date.startsWith(today.substring(0, 7)) },
            { id: "year", filter: (s: any) => s.date.startsWith(today.substring(0, 4)) },
        ];
        const exTypes = ["PUSHUP", "PULLUP", "SQUAT", "PLANK"] as const;
        const recordsData: any = {};

        for (const p of periods) {
            recordsData[p.id] = { badge: p.id === "day" ? "🥉" : p.id === "week" ? "🥈" : p.id === "month" ? "🥇" : "💎" };
            for (const ex of exTypes) {
                const periodSets = leaderboard.flatMap(u => (u.sets || []).filter((s: any) => s.exercise === ex && p.filter(s)).map((s: any) => ({
                    ...s,
                    userId: u.id,
                    nickname: u.nickname,
                    userTotalEx: ex === "PUSHUP" ? u.totalPushupsAllTime : ex === "PULLUP" ? u.totalPullupsAllTime : ex === "SQUAT" ? u.totalSquatsAllTime : u.totalPlanksAllTime
                })));

                // Calcul du Volume Top 3
                const volumeMap = new Map<string, { nickname: string, totalVolume: number }>();
                periodSets.forEach((s: any) => {
                    const prev = volumeMap.get(s.userId) || { nickname: s.nickname, totalVolume: 0 };
                    volumeMap.set(s.userId, { nickname: s.nickname, totalVolume: prev.totalVolume + s.reps });
                });
                const top3Volume = Array.from(volumeMap.values()).sort((a, b) => b.totalVolume - a.totalVolume).slice(0, 3);

                if (periodSets.length > 0) {
                    periodSets.sort((a: any, b: any) => b.reps - a.reps || b.userTotalEx - a.userTotalEx || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

                    const uniqueSetsMap = new Map<string, any>();
                    periodSets.forEach((s: any) => {
                        if (!uniqueSetsMap.has(s.userId)) uniqueSetsMap.set(s.userId, s);
                    });
                    const top3Sets = Array.from(uniqueSetsMap.values()).slice(0, 3).map((s: any) => ({ winner: s.nickname, maxReps: s.reps }));

                    recordsData[p.id][ex.toLowerCase() + "s"] = {
                        winner: top3Sets[0]?.winner, maxReps: top3Sets[0]?.maxReps, top3Sets, top3Volume
                    };
                } else {
                    recordsData[p.id][ex.toLowerCase() + "s"] = { winner: "Pas de record", maxReps: 0, top3Sets: [], top3Volume: [] };
                }
            }
        }

        // --- Classement Générosité (cadeau de reps à Milka) ---
        const nickById: Record<string, string> = Object.fromEntries(allUsers.map((u: any) => [u.id, u.nickname]));
        const genPeriods = [
            { id: "day", filter: (s: any) => s.date === today },
            { id: "week", filter: (s: any) => s.date >= formatDateISO(new Date(Date.now() - 6 * 86400000)) },
            { id: "month", filter: (s: any) => s.date.startsWith(today.substring(0, 7)) },
            { id: "year", filter: (s: any) => s.date.startsWith(today.substring(0, 4)) },
        ];
        const generosity: any = {};
        // Cadeau de naissance terminé (GIFT_ACTIVE=false) → generosity vide → l'encart "Générosité" se masque.
        if (GIFT_ACTIVE) for (const p of genPeriods) {
            const totals = new Map<string, number>();
            for (const s of giftsToMilka) {
                if (!p.filter(s)) continue;
                totals.set(s.userId, (totals.get(s.userId) || 0) + setEffort(s));
            }
            generosity[p.id] = Array.from(totals.entries())
                .map(([uid, total]) => ({ nickname: nickById[uid] || "?", total }))
                .sort((a, b) => b.total - a.total);
        }

        // Trophies Configuration (V3.1 Expansion)
        const milestonePaliers = [1000, 2000, 5000, 10000, 20000, 50000];
        const allTrophyBuckets = [
            ...milestonePaliers.map(p => ({ id: `pushups_${p}`, threshold: p, ex: "PUSHUP", label: `${p} Pompes`, emoji: p >= 10000 ? "💎" : "💪" })),
            ...milestonePaliers.map(p => ({ id: `pullups_${p}`, threshold: p, ex: "PULLUP", label: `${p} Tractions`, emoji: p >= 5000 ? "🦍" : "🧗" })),
            ...milestonePaliers.map(p => ({ id: `squats_${p}`, threshold: p, ex: "SQUAT", label: `${p} Squats`, emoji: p >= 10000 ? "🦾" : "🦵" })),
            ...milestonePaliers.map(p => ({ id: `planks_${p}`, threshold: p, ex: "PLANK", label: `${p}s Gainage`, emoji: "🛡️" })),
            { id: "streak_7", type: "streak", threshold: 7, label: "7j d'Assiduité", emoji: "🌱" },
            { id: "streak_30", type: "streak", threshold: 30, label: "30j d'Assiduité", emoji: "🔥" },
            { id: "streak_100", type: "streak", threshold: 100, label: "100j d'Assiduité", emoji: "👑" },
            { id: "perfect_10", type: "perfect", threshold: 10, label: "10 Jours Parfaits", emoji: "🎯" },
            { id: "flex_50", type: "flex", threshold: 50, label: "Flex (+50 bonus)", emoji: "🚀" },
            { id: "sprinter_1", type: "sprinter", threshold: 1, label: "Sprinteur 1j", emoji: "⚡" },
            { id: "sprinter_5", type: "sprinter", threshold: 5, label: "Sprinteur 5j", emoji: "🏎️" },
            { id: "sprinter_10", type: "sprinter", threshold: 10, label: "Sprinteur 10j", emoji: "🐆" },
            { id: "sprinter_30", type: "sprinter", threshold: 30, label: "Sprinteur 30j", emoji: "🛸" },
            { id: "sprinter_50", type: "sprinter", threshold: 50, label: "Sprinteur 50j", emoji: "🚀" },
            { id: "sprinter_100", type: "sprinter", threshold: 100, label: "Sprinteur 100j", emoji: "🌌" }
        ];

        // INVITÉ : absent du leaderboard (construit sur allUsers) → on retombe sur ses propres sets
        // pour que SES reps encodées s'affichent quand même (setsSelected / totalsSelected).
        const currentUserLB = leaderboard.find(u => u.id === userId) ?? ({ sets: currentUser?.sets ?? [] } as any);
        const earnedTrophies: any[] = [];
        const availableTrophies: any[] = [];

        for (const t of allTrophyBuckets) {
            const earnedBy: string[] = [];
            leaderboard.forEach(u => {
                let hasIt = false;
                const trophy = t as any;
                if (trophy.ex) {
                    const total = trophy.ex === "PUSHUP" ? u.totalPushupsAllTime : trophy.ex === "PULLUP" ? u.totalPullupsAllTime : trophy.ex === "PLANK" ? u.totalPlanksAllTime : u.totalSquatsAllTime;
                    if (total >= t.threshold) hasIt = true;
                } else if (trophy.type === "streak") {
                    if (u.streakCurrent >= t.threshold) hasIt = true;
                } else if (trophy.type === "perfect") {
                    if (u.totalPerfectDays >= t.threshold) hasIt = true;
                } else if (trophy.type === "flex") {
                    const hasFlex = (u.sets || []).some((s: any) => {
                        const dayTotal = (u.sets || []).filter((ss: any) => ss.date === s.date)
                            .reduce((sum: number, ss: any) => sum + (ss.exercise === "PLANK" ? Math.floor(ss.reps / 5) : ss.reps), 0);
                        return dayTotal >= (getRequiredRepsForDate(s.date) + 50);
                    });
                    if (hasFlex) hasIt = true;
                } else if (trophy.type === "sprinter") {
                    if (u.sprinterCount >= t.threshold) hasIt = true;
                }

                if (hasIt) earnedBy.push(u.nickname);
            });

            if (earnedBy.length > 0) earnedTrophies.push({ ...t, winners: earnedBy });
            else availableTrophies.push(t);
        }

        // Special Days 2026 Logic
        const earnedSpecialDays: any[] = [];
        let availableSpecialDays: any[] = [];
        Object.entries(SPECIAL_DAYS).forEach(([date, info]) => {
            const winners = leaderboard.filter(u => {
                const dayTotal = (u.sets || []).filter((s: any) => s.date === date)
                    .reduce((sum: number, s: any) => sum + (s.exercise === "PLANK" ? Math.floor(s.reps / 5) : s.reps), 0);
                return dayTotal >= getRequiredRepsForDate(date);
            }).map(u => u.nickname);

            if (winners.length > 0) earnedSpecialDays.push({ date, ...info, winners });
            else if (date >= today) availableSpecialDays.push({ date, ...info });
        });

        // Limit to next 3 events
        availableSpecialDays = availableSpecialDays.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);

        // Cagnotte Rewards Suggestions
        const potEur = leaderboard.reduce((sum, u) => sum + u.finesDueEur + u.finesPaidEur + (u.potEventsEur || 0), 0);
        const rewardsTiers = [
            { min: 0, label: "Encore un effort 😄" },
            { min: 2, label: "Un pain au chocolat" },
            { min: 5, label: "Un paquet de chips" },
            { min: 10, label: "Une tournée de softs" },
            { min: 20, label: "Un apéro sympa" },
            { min: 50, label: "Un gros apéro" },
            { min: 100, label: "Un resto simple" },
            { min: 200, label: "10 Pizzas !" },
            { min: 500, label: "Gros resto + boissons" },
            { min: 1000, label: "Un week-end en groupe" },
            { min: 2000, label: "Gros événement" },
            { min: 5000, label: "Week-end luxe" },
            { min: 10000, label: "Voyage de groupe ✈️" },
        ];
        const currentReward = [...rewardsTiers].reverse().find(r => potEur >= r.min) || rewardsTiers[0];
        const nextReward = rewardsTiers.find(r => r.min > potEur);

        // Graphs (Simplified)
        const currentUserSummary = sharedSummaries.find(s => s.id === userId);
        const currentUserMaxStreak = currentUserSummary?.maxSuccessStreak || 0;

        const myDaily30 = getDatesInRangeToToday(startDate30).map(date => {
            const daySets = (currentUserLB?.sets || []).filter((s: any) => s.date === date);
            const total = daySets.reduce((sum: number, s: any) => sum + (s.exercise === "PLANK" ? Math.floor(s.reps / 5) : s.reps), 0);
            const req = getDailyTargetForUserOnDate(currentUser, date);
            
            // Exemption logic (consistent with fine calculation)
            const isOnboardingExempt = currentUser.onboardingStartedAt && currentUserMaxStreak < 21;
            const isExcused = isOnboardingExempt || currentUser.buyoutPaid || (currentUser.medicalCertificates?.some((c: any) => date >= c.startDateISO && date <= c.endDateISO));

            return {
                date,
                pushups: daySets.filter((s: any) => s.exercise === "PUSHUP").reduce((sum: number, s: any) => (sum || 0) + (s.reps || 0), 0),
                pullups: daySets.filter((s: any) => s.exercise === "PULLUP").reduce((sum: number, s: any) => (sum || 0) + (s.reps || 0), 0),
                squats: daySets.filter((s: any) => s.exercise === "SQUAT").reduce((sum: number, s: any) => (sum || 0) + (s.reps || 0), 0),
                total,
                requirement: req,
                isValidated: total + wheelBonusReps(wheelEffects.get(userId), date, daySets) >= req || isExcused
            };
        });

        const startDate365 = new Date(today);
        startDate365.setDate(startDate365.getDate() - 365);
        const myDaily365 = getDatesInRangeToToday(formatDateISO(startDate365)).map(date => {
            const daySets = (currentUserLB?.sets || []).filter((s: any) => s.date === date);
            const total = daySets.reduce((sum: number, s: any) => sum + (s.exercise === "PLANK" ? Math.floor(s.reps / 5) : s.reps), 0);
            const req = getDailyTargetForUserOnDate(currentUser, date);
            
            // Exemption logic (consistent with fine calculation)
            const isOnboardingExempt = currentUser.onboardingStartedAt && currentUserMaxStreak < 21;
            const isExcused = isOnboardingExempt || currentUser.buyoutPaid || (currentUser.medicalCertificates?.some((c: any) => date >= c.startDateISO && date <= c.endDateISO));

            return {
                date,
                pushups: daySets.filter((s: any) => s.exercise === "PUSHUP").reduce((sum: number, s: any) => (sum || 0) + (s.reps || 0), 0),
                pullups: daySets.filter((s: any) => s.exercise === "PULLUP").reduce((sum: number, s: any) => (sum || 0) + (s.reps || 0), 0),
                squats: daySets.filter((s: any) => s.exercise === "SQUAT").reduce((sum: number, s: any) => (sum || 0) + (s.reps || 0), 0),
                total,
                requirement: req,
                isValidated: total + wheelBonusReps(wheelEffects.get(userId), date, daySets) >= req || isExcused
            };
        });

        // --- 4. Badge Competition Data ---
        const badgeOwnerships = await (prisma as any).badgeOwnership.findMany({
            include: {
                badge: true,
                currentUser: { select: { nickname: true, image: true } }
            }
        });

        // summaries already computed above


        // Calcul des XP (Leaderboard XP V3)
        const xpScores = await calculateAllUsersXP(allUsers, badgeOwnerships, sharedSummaries);
        const currentUserXP = xpScores.find(x => x.id === userId);

        // --- 4. Onboarding December Bonus ---
        if (today >= "2026-12-01") {
            const minXP = xpScores.length > 0 ? xpScores[xpScores.length - 1].totalXP : 0;
            for (const u of allUsers) {
                if (u.onboardingStartedAt) {
                    const userXP = xpScores.find(x => x.id === u.id)?.totalXP || 0;
                    if (userXP > minXP) {
                        const hasBonus = u.xpAdjustments?.some((a: any) => a.reason === "ONBOARDING_DECEMBER_BONUS");
                        if (!hasBonus) {
                            try {
                                await (prisma as any).xpAdjustment.create({
                                    data: {
                                        userId: u.id,
                                        amount: 10000,
                                        reason: "ONBOARDING_DECEMBER_BONUS",
                                        date: today
                                    }
                                });
                            } catch (e) { }
                        }
                    }
                }
            }
        }


        const recentEvents = (await (prisma as any).badgeEvent.findMany({
            take: 30,
            orderBy: { createdAt: "desc" },
            include: {
                badge: true,
                fromUser: { select: { nickname: true, image: true } },
                toUser: { select: { nickname: true, image: true } },
                likes: { select: { userId: true } }
            }
        }))?.filter((ev: any) => ev.fromUserId !== ev.toUserId) || [];

        // Logic for "Badges in Danger" — uses shared helper (same as Pantheon)
        const dangerList = getCompetitiveDangerList({
            badgeOwnerships,
            summaries: sharedSummaries,
            allEvents: recentEvents,
            getXPForReward,
        }).slice(0, 5); // Dashboard shows max 5

        // --- Hourly Distribution (Pic d'activité) ---
        const hourlyDistribution: Record<number, number> = {};
        (currentUser.sets || []).forEach((set: any) => {
            if (!set.createdAt) return;
            const d = new Date(set.createdAt);
            if (isNaN(d.getTime())) return;
            const hour = d.getHours();
            hourlyDistribution[hour] = (hourlyDistribution[hour] || 0) + (set.reps || 0);
        });

        const hourlyData = Array.from({ length: 24 }, (_, i) => ({
            hour: i,
            reps: hourlyDistribution[i] || 0
        }));

        return NextResponse.json({
            todayISO: today,
            selectedDateISO: selectedDate,
            requiredReps: {
                selected: getDailyTargetForUserOnDate(currentUser, selectedDate),
                today: getDailyTargetForUserOnDate(currentUser, today)
            },
            setsSelected: {
                pushups: (currentUserLB?.sets || []).filter((s: any) => s.date === selectedDate && s.exercise === "PUSHUP").map((s: any) => s.reps),
                pullups: (currentUserLB?.sets || []).filter((s: any) => s.date === selectedDate && s.exercise === "PULLUP").map((s: any) => s.reps),
                squats: (currentUserLB?.sets || []).filter((s: any) => s.date === selectedDate && s.exercise === "SQUAT").map((s: any) => s.reps),
                planks: (currentUserLB?.sets || []).filter((s: any) => s.date === selectedDate && s.exercise === "PLANK").map((s: any) => s.reps),
            },
            totalsSelected: {
                pushups: (currentUserLB?.sets || []).filter((s: any) => s.date === selectedDate && s.exercise === "PUSHUP").reduce((sum: number, s: any) => sum + s.reps, 0),
                pullups: (currentUserLB?.sets || []).filter((s: any) => s.date === selectedDate && s.exercise === "PULLUP").reduce((sum: number, s: any) => sum + s.reps, 0),
                squats: (currentUserLB?.sets || []).filter((s: any) => s.date === selectedDate && s.exercise === "SQUAT").reduce((sum: number, s: any) => sum + s.reps, 0),
                planks: (currentUserLB?.sets || []).filter((s: any) => s.date === selectedDate && s.exercise === "PLANK").reduce((sum: number, s: any) => sum + s.reps, 0),
                total: (currentUserLB?.sets || []).filter((s: any) => s.date === selectedDate)
                    .reduce((sum: number, s: any) => sum + (s.exercise === "PLANK" ? Math.floor(s.reps / 5) : s.reps), 0)
            },

            leaderboard: leaderboard.map(({ sets, ...rest }) => rest),
            records: recordsData,
            generosity,
            xp: {
                leaderboard: xpScores,
                currentUser: currentUserXP
            },
            badges: {
                earned: { trophies: earnedTrophies, specialDays: earnedSpecialDays },
                available: { trophies: availableTrophies, specialDays: availableSpecialDays },
                competitive: {
                    ownerships: badgeOwnerships,
                    events: recentEvents,
                    danger: dangerList
                }
            },
            spriteAlerts, // ADMIN only : lignées créées sans sprite conforme (à générer) — [] pour les non-admins
            cagnotte: {
                enabled: today >= FINE_START_DATE,
                potEur,
                currentReward,
                nextReward,
                finesList: leaderboard.filter(u => u.finesDueEur > 0).map(u => ({ nickname: u.nickname, amount: u.finesDueEur })),
                // Sprint final : euros effacés (déjà retirés de potEur et de finesList) — pour l'expliquer sous le total.
                sprintErasedEur: leaderboard.reduce((sum, u) => sum + (u.sprintErasedEur || 0), 0),
            },
            // SPRINT FINAL (17 → 31/12/2026) : le message et la progression du joueur. Seulement pour un joueur qui encode
            //   (présent dans le classement : ni invité, ni fun, ni compte système), et seulement du 17 au 31.
            sprint: (() => {
                if (!sprintBannerVisible(today)) return null;
                const me = allUsers.find((u: any) => u.id === userId);
                if (!me) return null;
                const s = sprintFor(me, me.sets || [], me.id === GIFT_RECIPIENT_ID ? giftsToMilka : [], me.fines || [], today);
                return {
                    today, dates: SPRINT_DATES, wonDates: s.wonDates, daysWon: s.daysWon, creditEur: s.creditEur,
                    erasedEur: s.erasedEur, dueEur: s.dueEur, eurPerDay: SPRINT_EUR_PER_DAY, maxEur: SPRINT_MAX_EUR,
                };
            })(),
            sallyUp: {
                enabledForSelectedDate: isLastDayOfMonth(selectedDate),
                sallyDate, // le dernier jour du mois tant qu'il est encodable (visible toute la fenêtre), sinon null
                selectedDateReps: (allUsers.find(u => u.id === userId)?.sallyUps || []).find((s: any) => (s.type ?? "SALLY_UP") === "SALLY_UP" && s.date === (sallyDate ?? selectedDate))?.seconds || 0,
                monthPodium: allUsers.flatMap(u => (u.sallyUps || []).filter((s: any) => (s.type ?? "SALLY_UP") === "SALLY_UP" && s.date.startsWith(today.substring(0, 7))).map((s: any) => ({
                    nickname: u.nickname,
                    reps: s.seconds,
                    totalPushupsAllTime: (u.sets || []).filter((ss: any) => ss.exercise === "PUSHUP").reduce((sum: number, ss: any) => sum + ss.reps, 0),
                    totalPlanksAllTime: (u.sets || []).filter((ss: any) => ss.exercise === "PLANK").reduce((sum: number, ss: any) => sum + ss.reps, 0),
                    createdAt: s.createdAt
                }))).sort((a: any, b: any) => {
                    const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                    const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                    return b.reps - a.reps || b.totalPushupsAllTime - a.totalPushupsAllTime || aTime - bTime;
                }).slice(0, 3)
            },
            clockChallenge: {
                // Défi de l'Horloge — le 12 du mois. Score = TEMPS en secondes, le plus RAPIDE gagne. VISIBLE toute
                // la fenêtre d'encodage (clockDate = le 12 tant qu'il est encodable) ; le temps affiché/encodé cible CE 12.
                enabledForSelectedDate: is12thOfMonth(selectedDate),
                clockDate,
                selectedDateSeconds: (allUsers.find(u => u.id === userId)?.sallyUps || []).find((s: any) => s.type === "CLOCK_PUSHUP" && s.date === (clockDate ?? selectedDate))?.seconds || 0,
                monthPodium: allUsers.flatMap(u => (u.sallyUps || []).filter((s: any) => s.type === "CLOCK_PUSHUP" && s.date.startsWith(today.substring(0, 7))).map((s: any) => ({
                    nickname: u.nickname,
                    seconds: s.seconds,
                    totalPushupsAllTime: (u.sets || []).filter((ss: any) => ss.exercise === "PUSHUP").reduce((sum: number, ss: any) => sum + ss.reps, 0),
                    createdAt: s.createdAt
                }))).sort((a: any, b: any) => {
                    const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                    const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                    // plus RAPIDE d'abord (secondes ASC) ; égalité → plus de pompes all-time, puis soumission la + tôt
                    return a.seconds - b.seconds || b.totalPushupsAllTime - a.totalPushupsAllTime || aTime - bTime;
                }).slice(0, 3)
            },
            clock300: (() => {
                // Défi des 300 — fenêtre jours 297→300 (2026 : 24-27 oct). Toutes les entrées sont
                // stockées sous la date canonique (jour 300). Score = temps en secondes, le + RAPIDE gagne.
                const canon = clock300CanonicalDate(parseInt(selectedDate.slice(0, 4), 10));
                return {
                    enabledForSelectedDate: isClock300Window(selectedDate),
                    selectedDateSeconds: (allUsers.find(u => u.id === userId)?.sallyUps || []).find((s: any) => s.type === "CLOCK_300" && s.date === canon)?.seconds || 0,
                    monthPodium: allUsers.flatMap(u => (u.sallyUps || []).filter((s: any) => s.type === "CLOCK_300" && s.date === canon).map((s: any) => ({
                        nickname: u.nickname,
                        seconds: s.seconds,
                        totalPushupsAllTime: (u.sets || []).filter((ss: any) => ss.exercise === "PUSHUP").reduce((sum: number, ss: any) => sum + ss.reps, 0),
                        createdAt: s.createdAt
                    }))).sort((a: any, b: any) => {
                        const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                        const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                        return a.seconds - b.seconds || b.totalPushupsAllTime - a.totalPushupsAllTime || aTime - bTime;
                    }).slice(0, 3)
                };
            })(),
            ggBirthday: (() => {
                // Défi "Bats Gg" (26/06) : qui fait STRICTEMENT plus que Gg sur un exo gagne +500 XP ;
                // Gg gagne +500 par (exo × joueur) battu. Exos : pompes/tractions/squats + gainage (secondes).
                const isGg = (n: string | undefined | null) => (n || "").toLowerCase() === "gg";
                const EXOS = ["PUSHUP", "PULLUP", "SQUAT", "PLANK"];
                const gg = allUsers.find((u: any) => isGg(u.nickname));
                const sumExo = (u: any, exo: string) => (u?.sets || []).filter((s: any) => s.date === selectedDate && s.exercise === exo).reduce((a: number, s: any) => a + s.reps, 0);
                const me = allUsers.find((u: any) => u.id === userId);
                return {
                    enabledForSelectedDate: selectedDate.endsWith("-06-26"),
                    ggNickname: gg?.nickname ?? "Gg",
                    viewerIsGg: isGg(currentUser?.nickname),
                    bonus: 100,
                    perExo: EXOS.map((exo) => {
                        const ggReps = gg ? sumExo(gg, exo) : 0;
                        return {
                            exo,
                            mine: sumExo(me, exo),
                            gg: ggReps,
                            beatsCount: allUsers.filter((u: any) => !isGg(u.nickname) && sumExo(u, exo) < ggReps).length,
                        };
                    }),
                };
            })(),
            graphs: {
                myDaily: myDaily30,
                myDaily365: myDaily365
            },
            hourlyData
        });

    } catch (error) {
        console.error("Dashboard V3 Error:", error);
        return NextResponse.json({ message: "Erreur serveur" }, { status: 500 });
    }
}
