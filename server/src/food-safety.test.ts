import { describe, expect, it } from "vitest";
import { canTransitionLot, evaluateControlPoint, evaluateInspection, wouldCreateLotCycle } from "./food-safety.js";
describe("HACCP control evaluation", () => {
  it("checks numeric readings against configured critical limits", () => {
    expect(evaluateControlPoint({key:"cold",controlType:"temperature",minValue:0,maxValue:5},{ccpKey:"cold",value:3})).toBe("compliant");
    expect(evaluateControlPoint({key:"cold",controlType:"temperature",minValue:0,maxValue:5},{ccpKey:"cold",value:8})).toBe("non_compliant");
    expect(evaluateControlPoint({key:"ph",controlType:"ph",minValue:4,maxValue:6},{ccpKey:"ph",value:3})).toBe("non_compliant");
  });
  it("requires visual observations and applicable CCPs", () => {
    expect(evaluateControlPoint({key:"seal",controlType:"visual"},{ccpKey:"seal",response:"compliant"})).toBe("compliant");
    expect(() => evaluateControlPoint({key:"seal",controlType:"visual"},{ccpKey:"seal"})).toThrow();
  });
  it("scores inspection results and elevates failed critical controls", () => {
    expect(evaluateInspection([
      {key:"cold",controlType:"temperature",minValue:0,maxValue:5,critical:true},
      {key:"seal",controlType:"visual",critical:false}
    ],[
      {ccpKey:"cold",value:8},
      {ccpKey:"seal",response:"compliant"}
    ])).toMatchObject({failedCount:1,criticalFailures:1,compliancePercent:50});
  });
  it("rejects missing, duplicate, unknown and all-N/A observations", () => {
    const points=[{key:"a",controlType:"visual" as const},{key:"b",controlType:"visual" as const}];
    expect(() => evaluateInspection(points,[{ccpKey:"a",response:"compliant"}])).toThrow();
    expect(() => evaluateInspection(points,[{ccpKey:"a",response:"compliant"},{ccpKey:"a",response:"non_compliant"}])).toThrow();
    expect(() => evaluateInspection(points,[{ccpKey:"a",response:"not_applicable"},{ccpKey:"b",response:"not_applicable"}])).toThrow();
  });
});
describe("lot genealogy", () => {
  it("rejects direct and indirect genealogy cycles", () => {
    const edges=[{inputLotId:"A",outputLotId:"B"},{inputLotId:"B",outputLotId:"C"}];
    expect(wouldCreateLotCycle(edges,"C","A")).toBe(true);
    expect(wouldCreateLotCycle(edges,"A","C")).toBe(false);
    expect(wouldCreateLotCycle(edges,"A","A")).toBe(true);
  });
});
describe("lot lifecycle", () => {
  it("prevents release of recalled and consumed lots", () => {
    expect(canTransitionLot("quarantined","released")).toBe(true);
    expect(canTransitionLot("released","on_hold")).toBe(true);
    expect(canTransitionLot("recalled","released")).toBe(false);
    expect(canTransitionLot("consumed","recalled")).toBe(false);
  });
});
