import { describe, expect, it } from "vitest"
import { BUYOUT_PRICE_EUR, GREEN_FRIDAY_PRICE_EUR, buyoutPriceEur, isGreenFriday } from "./price"

describe("prix du buy-out", () => {
    it("Green Friday : 5 € le 4 décembre 2026 seulement", () => {
        expect(GREEN_FRIDAY_PRICE_EUR).toBe(5)
        expect(isGreenFriday("2026-12-04")).toBe(true)
        expect(buyoutPriceEur("2026-12-04")).toBe(5)
    })
    it("50 € la veille, le lendemain et les autres années", () => {
        expect(BUYOUT_PRICE_EUR).toBe(50)
        for (const d of ["2026-12-03", "2026-12-05", "2025-12-04", "2027-12-04", "2026-11-27"]) {
            expect(isGreenFriday(d)).toBe(false)
            expect(buyoutPriceEur(d)).toBe(50)
        }
    })
})
