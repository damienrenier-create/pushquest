import { PrismaClient } from "@prisma/client";

async function main() {
    const prisma = new PrismaClient();
    const user = await (prisma.user as any).findFirst();
    if (user) {
        console.log("User fields:", Object.keys(user));
    } else {
        console.log("No user found.");
    }
    await prisma.$disconnect();
}

main();
