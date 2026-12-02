import FoodSafetyWorkspace from "./FoodSafetyWorkspace.js";
import CorrectiveRecallWorkspace from "./CorrectiveRecallWorkspace.js";
import SupplierAuditWorkspace from "./SupplierAuditWorkspace.js";
import SanitationAllergenWorkspace from "./SanitationAllergenWorkspace.js";
import ReleaseGovernanceWorkspace from "./ReleaseGovernanceWorkspace.js";
import {useCallback,useEffect,useState,type FormEvent} from "react";

type User={id:string;name:string;email:string;role:string};
type Organization={id:string;name:string};
type Supplier={_id:string;code:string;name:string;category:string;contactName:string;email:string;country:string;certifications:string[];status:string};
type Facility={_id:string;code:string;name:string;type:string;city:string;region:string;country:string;timezone:string;status:string};
type Dashboard={metrics:{suppliers:number;approvedSuppliers:number;facilities:number;activeFacilities:number;onHoldSuppliers:number};recentActivity:Array<{_id:string;action:string;resourceType:string;details?:{name?:string;code?:string};at:string}>};
const statusOptions=["pending","approved","on_hold","blocked"];
const facilityStatuses=["active","suspended","closed"];
const label=(value:string)=>value.replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());

export default function App(){
 const [token,setToken]=useState(()=>localStorage.getItem("foodshield_token")??"");
 const [user,setUser]=useState<User|null>(null);
 const [organization,setOrganization]=useState<Organization|null>(null);
 const [mode,setMode]=useState<"login"|"register">("login");
 const [tab,setTab]=useState<"overview"|"suppliers"|"facilities"|"audit"|"traceability"|"recalls"|"assurance"|"sanitation"|"release">("overview");
 const [suppliers,setSuppliers]=useState<Supplier[]>([]);
 const [facilities,setFacilities]=useState<Facility[]>([]);
 const [dashboard,setDashboard]=useState<Dashboard|null>(null);
 const [audit,setAudit]=useState<Dashboard["recentActivity"]>([]);
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");

 const request=useCallback(async<T,>(path:string,init:RequestInit={})=>{
  const headers:Record<string,string>={"Content-Type":"application/json"};
  if(token)headers.Authorization="Bearer "+token;
  if(init.headers&&!(init.headers instanceof Headers))Object.assign(headers,init.headers);
  const response=await fetch("/api/v1"+path,{...init,headers});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error?.message??"The request could not be completed");
  return data as T;
 },[token]);

 const refresh=useCallback(async()=>{
  const [me,summary,supplierResult,facilityResult,auditResult]=await Promise.all([
   request<{user:User;organization:Organization}>("/auth/me"),
   request<Dashboard>("/dashboard"),
   request<{data:Supplier[]}>("/suppliers?limit=100"),
   request<{data:Facility[]}>("/facilities?limit=100"),
   request<{data:Dashboard["recentActivity"]}>("/audit?limit=12")
  ]);
  setUser(me.user);setOrganization(me.organization);setDashboard(summary);setSuppliers(supplierResult.data);setFacilities(facilityResult.data);setAudit(auditResult.data);
 },[request]);

 useEffect(()=>{if(!token){setLoading(false);return;}let active=true;void refresh().catch(e=>{if(active){setError(e instanceof Error?e.message:"Session could not be restored");localStorage.removeItem("foodshield_token");setToken("");}}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[token,refresh]);

 async function authenticate(event:FormEvent<HTMLFormElement>){
  event.preventDefault();setBusy(true);setError("");setNotice("");
  const values=Object.fromEntries(new FormData(event.currentTarget).entries());
  try{
   const path=mode==="register"?"/auth/register":"/auth/login";
   const result=await request<{token:string;user:User;organization:Organization}>(path,{method:"POST",body:JSON.stringify(values)});
   localStorage.setItem("foodshield_token",result.token);setUser(result.user);setOrganization(result.organization);setToken(result.token);setNotice("Welcome to your FoodShield workspace.");
  }catch(e){setError(e instanceof Error?e.message:"Authentication failed");}finally{setBusy(false);setLoading(false);}
 }

 async function createRecord(event:FormEvent<HTMLFormElement>,kind:"suppliers"|"facilities"){
  event.preventDefault();setBusy(true);setError("");setNotice("");
  const form=event.currentTarget;const body:Record<string,unknown>=Object.fromEntries(new FormData(form).entries());
  if(kind==="suppliers")body.certifications=String(body.certifications??"").split(",").map(v=>v.trim()).filter(Boolean);
  try{await request("/"+kind,{method:"POST",body:JSON.stringify(body)});form.reset();await refresh();setNotice(kind==="suppliers"?"Supplier added successfully.":"Facility added successfully.");}
  catch(e){setError(e instanceof Error?e.message:"Record could not be saved");}finally{setBusy(false);}
 }

 async function updateStatus(kind:"suppliers"|"facilities",id:string,status:string){
  setError("");setNotice("");
  try{await request("/"+kind+"/"+id+"/status",{method:"PATCH",body:JSON.stringify({status})});await refresh();setNotice("Status updated.");}
  catch(e){setError(e instanceof Error?e.message:"Status could not be updated");}
 }

 function signOut(){localStorage.removeItem("foodshield_token");setToken("");setUser(null);setOrganization(null);setSuppliers([]);setFacilities([]);setDashboard(null);setAudit([]);setTab("overview");setError("");}

 if(loading)return <main className="auth-shell"><div className="auth-card">Loading FoodShield workspace…</div></main>;
 if(!token||!user)return <main className="auth-shell"><section className="auth-card"><div className="brand auth-brand"><span className="brand-mark">F</span><span>foodshield<small>QUALITY OPERATIONS</small></span></div><p className="eyebrow">FOOD SAFETY MANAGEMENT</p><h1>{mode==="login"?"Welcome back.":"Create your workspace."}</h1><p className="subheading">{mode==="login"?"Sign in to manage suppliers, facilities and quality operations.":"Start a private organization workspace for your food business."}</p>{error&&<div className="alert">{error}</div>}<form className="auth-form" onSubmit={authenticate}>{mode==="register"&&<label>Full name<input name="name" required minLength={2} autoComplete="name"/></label>}<label>Email address<input name="email" type="email" required autoComplete="email"/></label><label>Password<input name="password" type="password" required minLength={mode==="register"?10:1} autoComplete={mode==="register"?"new-password":"current-password"}/></label>{mode==="register"&&<label>Organization name<input name="organizationName" required minLength={2}/></label>}<button className="primary full" disabled={busy}>{busy?"Please wait…":mode==="login"?"Sign in":"Create organization"}</button></form><p className="auth-switch">{mode==="login"?"New to FoodShield?":"Already registered?"} <button onClick={()=>{setMode(mode==="login"?"register":"login");setError("");}}>{mode==="login"?"Create an account":"Sign in"}</button></p><small className="sample-note">M2 workspace preview · Configure JWT_SECRET before shared environments.</small></section></main>;

 return <main className="shell"><aside className="sidebar"><div className="brand"><span className="brand-mark">F</span><span>foodshield<small>QUALITY OPERATIONS</small></span></div><div className="workspace-label">WORKSPACE</div><nav><button className={tab==="overview"?"active":""} onClick={()=>setTab("overview")}>◫ <span>Overview</span></button><button className={tab==="suppliers"?"active":""} onClick={()=>setTab("suppliers")}>♧ <span>Suppliers</span></button><button className={tab==="facilities"?"active":""} onClick={()=>setTab("facilities")}>⌂ <span>Facilities</span></button><button className={tab==="audit"?"active":""} onClick={()=>setTab("audit")}>☷ <span>Audit history</span></button><button className={tab==="traceability"?"active":""} onClick={()=>setTab("traceability")}>◉ <span>Traceability & HACCP</span></button><button className={tab==="recalls"?"active":""} onClick={()=>setTab("recalls")}>⚑ <span>Corrective action & recalls</span></button><button className={tab==="assurance"?"active":""} onClick={()=>setTab("assurance")}>✓ <span>Supplier assurance & audits</span></button><button className={tab==="sanitation"?"active":""} onClick={()=>setTab("sanitation")}>✣ <span>Sanitation & allergens</span></button><button className={tab==="release"?"active":""} onClick={()=>setTab("release")}>◇ <span>Cold chain & release</span></button></nav><div className="sidebar-bottom"><div className="avatar">{user.name.slice(0,2).toUpperCase()}</div><div><strong>{user.name}</strong><small>{label(user.role)}</small></div></div></aside><section className="main"><header className="topbar"><div><span className="crumb">{organization?.name??"Organization"}</span><span className="slash">/</span><strong>{label(tab)}</strong></div><div className="top-actions"><span className="status-dot"></span><span>Authenticated · {label(user.role)}</span><button onClick={signOut}>Sign out</button><div className="profile">{user.name.slice(0,2).toUpperCase()}</div></div></header><div className="content"><div className="page-heading"><div><p className="eyebrow">TENANT WORKSPACE / {label(tab).toUpperCase()}</p><h1>{tab==="overview"?"Food safety, in control.":tab==="suppliers"?"Supplier assurance.":tab==="facilities"?"Facility network.":tab==="traceability"?"Traceability & critical controls.":tab==="recalls"?"Corrective action & recall intelligence.":tab==="assurance"?"Supplier assurance & audit readiness.":tab==="sanitation"?"Sanitation & allergen changeover controls.":tab==="release"?"Cold-chain investigations and controlled lot release.":"Accountability, recorded."}</h1><p className="subheading">{tab==="overview"?"Your organization’s supplier and facility master data at a glance.":tab==="suppliers"?"Maintain supplier profiles, certifications and approval status.":tab==="facilities"?"Manage the locations where your food business operates.":tab==="traceability"?"Track product lots, HACCP plans, temperature controls and laboratory results.":tab==="recalls"?"Manage nonconformance risk, corrective action verification and recall response.":tab==="assurance"?"Assess supplier risk and run evidence-backed internal food safety audits.":tab==="sanitation"?"Verify cleaning cycles and allergen changeovers before production.":"Review immutable business registry activity for this organization."}</p></div><span className="role-pill">{label(user.role)}</span></div>
 {error&&<div className="alert inline-alert">{error}</div>}{notice&&<div className="notice">{notice}</div>}
 {tab==="overview"&&<><div className="metrics">{[{label:"SUPPLIERS",value:dashboard?.metrics.suppliers??0,note:"Registered partners",tone:"green"},{label:"APPROVED SUPPLIERS",value:dashboard?.metrics.approvedSuppliers??0,note:"Approved for sourcing",tone:"blue"},{label:"FACILITIES",value:dashboard?.metrics.facilities??0,note:"Registered locations",tone:"amber"},{label:"ON HOLD / BLOCKED",value:dashboard?.metrics.onHoldSuppliers??0,note:"Require quality review",tone:"rose"}].map(m=><article className="metric" key={m.label}><div className="metric-top"><span>{m.label}</span><i className={m.tone}></i></div><strong>{m.value}</strong><small>{m.note}</small></article>)}</div><div className="section-grid"><section className="panel"><div className="panel-heading"><div><h2>Supplier directory</h2><p>Latest supplier records in this organization</p></div><button className="text-button" onClick={()=>setTab("suppliers")}>Manage ↗</button></div><div className="table-wrap"><table><thead><tr><th>SUPPLIER</th><th>CATEGORY</th><th>COUNTRY</th><th>STATUS</th></tr></thead><tbody>{suppliers.slice(0,5).map(s=><tr key={s._id}><td><strong>{s.name}</strong><small>{s.code}</small></td><td>{label(s.category)}</td><td>{s.country}</td><td><span className={"pill "+s.status}>{label(s.status)}</span></td></tr>)}{suppliers.length===0&&<tr><td colSpan={4}>No suppliers registered yet.</td></tr>}</tbody></table></div></section><section className="panel"><div className="panel-heading"><div><h2>Facility network</h2><p>Active business locations</p></div><button className="text-button" onClick={()=>setTab("facilities")}>Manage ↗</button></div>{facilities.slice(0,5).map(f=><div className="focus-item" key={f._id}><span className="focus-number">⌂</span><div><strong>{f.name}</strong><small>{f.code} · {f.city}, {f.country}</small></div><span className={"pill "+f.status}>{label(f.status)}</span></div>)}{facilities.length===0&&<p className="empty">No facilities registered yet.</p>}</section></div></>}
 {tab==="suppliers"&&<div className="registry-layout"><section className="panel"><div className="panel-heading"><div><h2>Add supplier</h2><p>Supplier master record</p></div></div><form className="record-form" onSubmit={e=>createRecord(e,"suppliers")}><label>Supplier code<input name="code" required minLength={2} maxLength={20} placeholder="SUP-001"/></label><label>Supplier name<input name="name" required/></label><label>Category<select name="category" required><option value="ingredient">Ingredient</option><option value="packaging">Packaging</option><option value="logistics">Logistics</option><option value="cleaning">Cleaning</option><option value="equipment">Equipment</option><option value="other">Other</option></select></label><label>Contact person<input name="contactName" required/></label><label>Email<input name="email" type="email" required/></label><label>Phone<input name="phone"/></label><label>Country<input name="country" required/></label><label>Certifications<input name="certifications" placeholder="HACCP, ISO 22000"/></label><button className="primary full" disabled={busy||!["owner","admin","quality_manager"].includes(user.role)}>Add supplier</button></form></section><section className="panel"><div className="panel-heading"><div><h2>Supplier directory</h2><p>{suppliers.length} records · Organization-scoped</p></div></div><div className="table-wrap"><table><thead><tr><th>SUPPLIER</th><th>CATEGORY</th><th>COUNTRY</th><th>STATUS</th></tr></thead><tbody>{suppliers.map(s=><tr key={s._id}><td><strong>{s.name}</strong><small>{s.code} · {s.contactName}</small></td><td>{label(s.category)}</td><td>{s.country}</td><td><select className="status-select" value={s.status} disabled={!["owner","admin","quality_manager"].includes(user.role)} onChange={e=>void updateStatus("suppliers",s._id,e.target.value)}>{statusOptions.map(v=><option key={v} value={v}>{label(v)}</option>)}</select></td></tr>)}{suppliers.length===0&&<tr><td colSpan={4}>No supplier records yet.</td></tr>}</tbody></table></div></section></div>}
 {tab==="facilities"&&<div className="registry-layout"><section className="panel"><div className="panel-heading"><div><h2>Register facility</h2><p>Food business location master</p></div></div><form className="record-form" onSubmit={e=>createRecord(e,"facilities")}><label>Facility code<input name="code" required minLength={2} maxLength={20} placeholder="FAC-001"/></label><label>Facility name<input name="name" required/></label><label>Facility type<select name="type"><option value="manufacturing">Manufacturing</option><option value="processing">Processing</option><option value="warehouse">Warehouse</option><option value="distribution">Distribution</option><option value="retail">Retail</option><option value="laboratory">Laboratory</option></select></label><label>Address<input name="address" required/></label><label>City<input name="city" required/></label><label>Region / state<input name="region" required/></label><label>Country<input name="country" required/></label><label>Timezone<input name="timezone" required placeholder="Asia/Kolkata"/></label><label>Licence reference<input name="licenseReference"/></label><button className="primary full" disabled={busy||!["owner","admin","quality_manager"].includes(user.role)}>Add facility</button></form></section><section className="panel"><div className="panel-heading"><div><h2>Facility directory</h2><p>{facilities.length} records · Organization-scoped</p></div></div><div className="table-wrap"><table><thead><tr><th>FACILITY</th><th>TYPE</th><th>LOCATION</th><th>STATUS</th></tr></thead><tbody>{facilities.map(f=><tr key={f._id}><td><strong>{f.name}</strong><small>{f.code}</small></td><td>{label(f.type)}</td><td>{f.city}, {f.country}</td><td><select className="status-select" value={f.status} disabled={!["owner","admin","quality_manager"].includes(user.role)} onChange={e=>void updateStatus("facilities",f._id,e.target.value)}>{facilityStatuses.map(v=><option key={v} value={v}>{label(v)}</option>)}</select></td></tr>)}{facilities.length===0&&<tr><td colSpan={4}>No facility records yet.</td></tr>}</tbody></table></div></section></div>}
 {tab==="traceability"&&<FoodSafetyWorkspace token={token} role={user.role} facilities={facilities} suppliers={suppliers}/>}{tab==="recalls"&&<CorrectiveRecallWorkspace token={token} userId={user.id} role={user.role}/>}{tab==="assurance"&&<SupplierAuditWorkspace token={token} role={user.role} suppliers={suppliers} facilities={facilities}/>}{tab==="sanitation"&&<SanitationAllergenWorkspace token={token} role={user.role} facilities={facilities}/>}{tab==="release"&&<ReleaseGovernanceWorkspace token={token} role={user.role}/>}{tab==="audit"&&<section className="panel"><div className="panel-heading"><div><h2>Audit history</h2><p>Append-only registry events for your organization</p></div></div><div className="table-wrap"><table><thead><tr><th>TIME</th><th>ACTION</th><th>RESOURCE</th><th>DETAIL</th></tr></thead><tbody>{audit.map(a=><tr key={a._id}><td>{new Date(a.at).toLocaleString()}</td><td>{label(a.action)}</td><td>{label(a.resourceType)}</td><td>{a.details?.name??a.details?.code??"—"}</td></tr>)}{audit.length===0&&<tr><td colSpan={4}>No audit events yet.</td></tr>}</tbody></table></div></section>}
 <footer>FOODSHIELD <span>·</span> Food safety & quality assurance workspace <span className="footer-right">M9 / M10 COLD-CHAIN & LOT RELEASE GOVERNANCE</span></footer></div></section></main>;
}
