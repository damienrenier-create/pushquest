import { defineConfig } from "vitest/config"
import { fileURLToPath } from "node:url"

// Tests unitaires du moteur de combat Nexus Jaune Éclair (modules purs, zéro React).
// On limite volontairement le scope à src/lib/gamebook/yellow pour ne pas balayer
// tout le projet (Next/Prisma) et garder un run rapide.
export default defineConfig({
    resolve: {
        alias: {
            "@": fileURLToPath(new URL("./src", import.meta.url)),
        },
    },
    test: {
        environment: "node",
        include: ["src/lib/gamebook/yellow/**/*.test.ts", "src/lib/mcp/**/*.test.ts", "src/lib/advent/**/*.test.ts", "src/lib/buyout/**/*.test.ts", "src/lib/invites/**/*.test.ts", "src/lib/sprint/**/*.test.ts"], // + connecteur Claude (27/11/2026), calendrier de l'Avent (01/12/2026), prix du buy-out (04/12/2026), liens personnels et Sprint final (17/12/2026)
    },
})
