import {describe,expect,it} from "vitest";
import {isSecureEvidenceReference,isIndependentEvidenceReviewer,isEvidenceCoverageComplete,nextEvidenceVersion} from "./supplier-capa-evidence.js";
describe("supplier CAPA evidence verification policy",()=>{
 it("accepts only opaque secure-storage references",()=>{
  expect(isSecureEvidenceReference("vault://foodshield/capa/evidence-1")).toBe(true);
  expect(isSecureEvidenceReference("s3://bucket/key")).toBe(true);
  expect(isSecureEvidenceReference("https://example.com/file")).toBe(false);
  expect(isSecureEvidenceReference("vault://bucket/../secret")).toBe(false);
 });
 it("requires evidence reviewer independence from submitter, requester and owner",()=>{
  const base={submitterId:"supplier-user",requesterId:"quality-a",ownerId:"quality-b",reviewerId:"quality-c"};
  expect(isIndependentEvidenceReviewer(base)).toBe(true);
  expect(isIndependentEvidenceReviewer({...base,reviewerId:"supplier-user"})).toBe(false);
  expect(isIndependentEvidenceReviewer({...base,reviewerId:"quality-a"})).toBe(false);
  expect(isIndependentEvidenceReviewer({...base,reviewerId:"quality-b"})).toBe(false);
 });
 it("requires the current version of every required category to be accepted",()=>{
  const required=["root_cause_analysis","implementation_record","effectiveness_check"];
  expect(isEvidenceCoverageComplete(required,required.map(category=>({category,decision:"accepted" as const})))).toBe(true);
  expect(isEvidenceCoverageComplete(required,[{category:required[0]!,decision:"accepted"},{category:required[1]!,decision:"accepted"},{category:required[2]!,decision:"more_info"}])).toBe(false);
  expect(isEvidenceCoverageComplete([],[])).toBe(false);
 });
 it("increments versions without overwriting history",()=>expect(nextEvidenceVersion([1,2,4])).toBe(5));
});
