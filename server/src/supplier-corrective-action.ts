export const supplierActionStatuses=["requested","acknowledged","response_submitted","rework_required","verified","closed"] as const;
export type SupplierActionStatus=typeof supplierActionStatuses[number];
const transitions:Record<SupplierActionStatus,SupplierActionStatus[]>={requested:["acknowledged"],acknowledged:["response_submitted"],response_submitted:["verified","rework_required"],rework_required:["response_submitted"],verified:["closed"],closed:[]};
export const canTransitionSupplierAction=(from:SupplierActionStatus,to:SupplierActionStatus)=>transitions[from].includes(to);
export const canVerifySupplierAction=(input:{status:SupplierActionStatus;createdBy:string;ownerId:string;actorId:string})=>input.status==="response_submitted"&&input.createdBy!==input.actorId&&input.ownerId!==input.actorId;
export const hasSupplierResponseEvidence=(input:{summary:string;evidenceReferences:string[]})=>input.summary.trim().length>=20&&input.evidenceReferences.length>0&&input.evidenceReferences.every(v=>/^(vault|s3|gs):\/\/[A-Za-z0-9._/-]{1,480}$/.test(v)&&!v.includes(".."));
