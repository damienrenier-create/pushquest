import { PrismaClient } from "@prisma/client";

async function main() {
    const prisma = new PrismaClient();
    const result = await prisma.$queryRaw`
        SELECT column_name 
        FROM information_schema.columns 
        WHERE table_name = 'User'
    `;
    console.log("Actual DB columns for User:", result);
    await prisma.$disconnect();
}

main();
