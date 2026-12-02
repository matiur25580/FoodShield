export type SanitationResult="pass"|"fail";
export function evaluateSanitation(input:{visualInspection:boolean;chemicalConcentration?:number;minimumConcentration?:number;maximumConcentration?:number;result:SanitationResult}){
 if(input.minimumConcentration!==undefined&&input.maximumConcentration!==undefined&&input.minimumConcentration>input.maximumConcentration)throw new Error("Minimum concentration cannot exceed maximum concentration");
 const concentrationRequired=input.minimumConcentration!==undefined||input.maximumConcentration!==undefined;
 const concentrationValid=concentrationRequired?input.chemicalConcentration!==undefined&&Number.isFinite(input.chemicalConcentration)&&(input.minimumConcentration===undefined||input.chemicalConcentration>=input.minimumConcentration)&&(input.maximumConcentration===undefined||input.chemicalConcentration<=input.maximumConcentration):input.chemicalConcentration===undefined||Number.isFinite(input.chemicalConcentration);
 const passed=input.result==="pass"&&input.visualInspection&&concentrationValid;
 return {result:passed?"pass" as const:"fail" as const,visualInspection:input.visualInspection,concentrationValid,reason:!input.visualInspection?"Visual inspection failed":!concentrationValid?"Chemical concentration is outside the configured range":input.result==="fail"?"Operator recorded a failed sanitation verification":""};
}
export function evaluateAllergenChangeover(input:{previousAllergens:string[];targetAllergens:string[];cleaningProcedure:string;visualInspection:boolean;swabResult:"pass"|"fail"|"not_required"|"not_performed"}){
 const previous=new Set(input.previousAllergens.map(x=>x.trim().toLowerCase()).filter(Boolean)),target=new Set(input.targetAllergens.map(x=>x.trim().toLowerCase()).filter(Boolean));
 const removed=[...previous].filter(x=>!target.has(x)),added=[...target].filter(x=>!previous.has(x)),requiresSwab=removed.length>0;
 const passed=input.cleaningProcedure.trim().length>=5&&input.visualInspection&&(!requiresSwab||input.swabResult==="pass");
 return {result:passed?"pass" as const:"fail" as const,removedAllergens:removed,addedAllergens:added,requiresSwab,reason:!input.cleaningProcedure.trim()?"Cleaning procedure is required":!input.visualInspection?"Visual inspection failed":requiresSwab&&input.swabResult!=="pass"?"A passing allergen swab is required when allergens are removed":"",methodology:"A swab is required whenever one or more allergens present on the previous product are absent from the target product. The application does not infer safe cleaning from a product label or verify laboratory evidence."};
}
