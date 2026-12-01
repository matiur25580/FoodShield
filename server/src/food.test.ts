import {describe,expect,it} from "vitest";
import {isAllowedFacilityTransition,isAllowedSupplierTransition,isValidBusinessCode} from "./routes/food.js";
describe("FoodShield M2 master-data invariants",()=>{
 it("accepts only bounded human-readable business codes",()=>{expect(isValidBusinessCode("SUP-001")).toBe(true);expect(isValidBusinessCode("A")).toBe(false);expect(isValidBusinessCode("bad code")).toBe(false);expect(isValidBusinessCode("X".repeat(21))).toBe(false);});
 it("guards supplier approval and hold lifecycle",()=>{expect(isAllowedSupplierTransition("pending","approved")).toBe(true);expect(isAllowedSupplierTransition("approved","blocked")).toBe(true);expect(isAllowedSupplierTransition("blocked","approved")).toBe(false);});
 it("makes closed facilities terminal",()=>{expect(isAllowedFacilityTransition("active","suspended")).toBe(true);expect(isAllowedFacilityTransition("suspended","active")).toBe(true);expect(isAllowedFacilityTransition("closed","active")).toBe(false);});
});
