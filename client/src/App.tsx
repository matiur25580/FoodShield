import { useCallback, useEffect, useState, type FormEvent } from "react";

type User = { id: string; name: string; email: string; role: string };
type Facility = { _id: string; code: string; name: string; type: string; status: string; address: { city: string; country: string } };
type Supplier = { _id: string; supplierCode: string; legalName: string; country: string; riskTier: string; approvalStatus: string };
type Session = { accessToken: string; user: User; organization: { name: string; slug: string } };
const API = "/api/v1";

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [members, setMembers] = useState<User[]>([]);
  const [tab, setTab] = useState<"facilities" | "suppliers" | "members">("facilities");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [auth, setAuth] = useState({ organizationName: "", organizationSlug: "", name: "", email: "", password: "" });
  const [facility, setFacility] = useState({ code: "", name: "", type: "manufacturing", line1: "", city: "", country: "" });
  const [supplier, setSupplier] = useState({ supplierCode: "", legalName: "", country: "", riskTier: "medium" });

  const api = useCallback(async (path: string, options: RequestInit = {}) => {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: { "Content-Type": "application/json", ...(session ? { Authorization: `Bearer ${session.accessToken}` } : {}), ...options.headers }
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error?.message || "Request failed");
    return body;
  }, [session]);

  const refresh = useCallback(async () => {
    if (!session) return;
    try {
      const [facilityResult, supplierResult, memberResult] = await Promise.all([
        api("/facilities"), api("/suppliers"), api("/organization/members")
      ]);
      setFacilities(facilityResult.data);
      setSuppliers(supplierResult.data);
      setMembers(memberResult.data);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load workspace"); }
  }, [api, session]);
  useEffect(() => { void refresh(); }, [refresh]);

  async function submitAuth(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = await fetch(`${API}/auth/${mode === "register" ? "register" : "login"}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "register" ? auth : { organizationSlug: auth.organizationSlug, email: auth.email, password: auth.password })
      });
      const body = await result.json();
      if (!result.ok) throw new Error(body.error?.message || "Authentication failed");
      setSession(body.data); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Authentication failed"); }
    finally { setBusy(false); }
  }

  async function submitFacility(event: FormEvent) {
    event.preventDefault(); setError("");
    try {
      await api("/facilities", { method: "POST", body: JSON.stringify({ code: facility.code, name: facility.name, type: facility.type, address: { line1: facility.line1, city: facility.city, country: facility.country } }) });
      setFacility({ code: "", name: "", type: "manufacturing", line1: "", city: "", country: "" }); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to create facility"); }
  }
  async function submitSupplier(event: FormEvent) {
    event.preventDefault(); setError("");
    try {
      await api("/suppliers", { method: "POST", body: JSON.stringify({ ...supplier, categories: [] }) });
      setSupplier({ supplierCode: "", legalName: "", country: "", riskTier: "medium" }); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to create supplier"); }
  }

  if (!session) return (
    <main className="auth-shell">
      <section className="auth-brand"><div className="brand-mark">F</div><div className="auth-logo">foodshield</div><p>Food safety, quality assurance and recall operations in one trusted workspace.</p><div className="auth-proof"><span>✓</span> Tenant-isolated quality operations</div><div className="auth-proof"><span>✓</span> Auditable supplier and facility records</div></section>
      <form className="auth-card" onSubmit={submitAuth}>
        <p className="eyebrow">FOODSHIELD WORKSPACE</p><h1>{mode === "register" ? "Create your organization" : "Welcome back"}</h1><p className="auth-sub">Sign in to manage your food safety operations.</p>
        {mode === "register" && <><label>Organization name<input required minLength={2} value={auth.organizationName} onChange={e => setAuth({ ...auth, organizationName: e.target.value })} placeholder="Northstar Foods" /></label><label>Organization URL slug<input required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={auth.organizationSlug} onChange={e => setAuth({ ...auth, organizationSlug: e.target.value })} placeholder="northstar-foods" /></label><label>Your name<input required value={auth.name} onChange={e => setAuth({ ...auth, name: e.target.value })} placeholder="Quality administrator" /></label></>}
        <label>Organization slug<input required value={auth.organizationSlug} onChange={e => setAuth({ ...auth, organizationSlug: e.target.value })} placeholder="your-organization" /></label>
        <label>Email address<input required type="email" value={auth.email} onChange={e => setAuth({ ...auth, email: e.target.value })} placeholder="you@company.com" /></label>
        <label>Password<input required type="password" minLength={mode === "register" ? 12 : 1} value={auth.password} onChange={e => setAuth({ ...auth, password: e.target.value })} placeholder={mode === "register" ? "At least 12 characters" : "Your password"} /></label>
        {error && <div className="error-message">{error}</div>}
        <button className="primary auth-submit" disabled={busy}>{busy ? "Please wait…" : mode === "register" ? "Create workspace →" : "Sign in →"}</button>
        <p className="auth-switch">{mode === "register" ? "Already have a workspace?" : "New to FoodShield?"} <button type="button" onClick={() => { setMode(mode === "register" ? "login" : "register"); setError(""); }}> {mode === "register" ? "Sign in" : "Create organization"}</button></p>
        <small className="auth-security">Passwords are stored as salted scrypt hashes. Access tokens expire after 30 minutes.</small>
      </form>
    </main>
  );

  return (
    <main className="app-shell">
      <aside className="sidebar"><div className="brand"><span className="brand-mark">F</span><span>foodshield<small>QUALITY OPERATIONS</small></span></div><div className="workspace-label">WORKSPACE</div><nav><a className="active" href="#overview">◫ <span>Overview</span></a><a href="#facilities" onClick={() => setTab("facilities")}>⌂ <span>Facilities</span></a><a href="#suppliers" onClick={() => setTab("suppliers")}>♧ <span>Suppliers</span></a><a href="#members" onClick={() => setTab("members")}>◎ <span>Team access</span></a></nav><div className="sidebar-bottom"><div className="avatar">{session.user.name.slice(0, 2).toUpperCase()}</div><div><strong>{session.user.name}</strong><small>{session.user.role.replace("_", " ")}</small></div></div></aside>
      <section className="main"><header className="topbar"><div><span className="crumb">{session.organization.name}</span><span className="slash">/</span><strong>Registry</strong></div><div className="top-actions"><span className="status-dot"></span><span>Secure workspace</span><button onClick={() => setSession(null)}>Sign out</button></div></header>
        <div className="content"><div className="page-heading"><div><p className="eyebrow">ORGANIZATION REGISTRY · {session.organization.slug.toUpperCase()}</p><h1>Your food business network.</h1><p className="subheading">Manage facilities, supplier relationships and organization access in one tenant-scoped workspace.</p></div><span className="role-chip">{session.user.role.replace("_", " ")}</span></div>
          {error && <div className="error-banner">{error}</div>}
          <div className="metrics"><article className="metric"><div className="metric-top">Registered facilities</div><strong>{facilities.length}</strong><small>Within this organization</small></article><article className="metric"><div className="metric-top">Supplier records</div><strong>{suppliers.length}</strong><small>Organization-scoped directory</small></article><article className="metric"><div className="metric-top">Team members</div><strong>{members.length}</strong><small>Role-based workspace access</small></article><article className="metric"><div className="metric-top">Audit-ready actions</div><strong>On</strong><small>Registry changes are recorded</small></article></div>
          <div className="registry-layout"><section className="panel registry-panel"><div className="tabs"><button className={tab === "facilities" ? "selected" : ""} onClick={() => setTab("facilities")}>Facilities <span>{facilities.length}</span></button><button className={tab === "suppliers" ? "selected" : ""} onClick={() => setTab("suppliers")}>Suppliers <span>{suppliers.length}</span></button><button className={tab === "members" ? "selected" : ""} onClick={() => setTab("members")}>Team <span>{members.length}</span></button></div>
            {tab === "facilities" && <div className="table-list"><div className="list-heading"><div><h2>Facility directory</h2><p>Manufacturing, processing and distribution sites</p></div></div>{facilities.length ? facilities.map(item => <div className="record-row" key={item._id}><div className="record-icon">⌂</div><div className="record-main"><strong>{item.name}</strong><small>{item.code} · {item.address.city}, {item.address.country}</small></div><span className="record-tag">{item.type}</span><span className={`status-tag ${item.status}`}>{item.status}</span></div>) : <p className="empty-state">No facilities registered yet. Add your first site using the form.</p>}</div>}
            {tab === "suppliers" && <div className="table-list"><div className="list-heading"><div><h2>Supplier directory</h2><p>Approved and prospective supply partners</p></div></div>{suppliers.length ? suppliers.map(item => <div className="record-row" key={item._id}><div className="record-icon">♧</div><div className="record-main"><strong>{item.legalName}</strong><small>{item.supplierCode} · {item.country}</small></div><span className={`risk-tag ${item.riskTier}`}>{item.riskTier} risk</span><span className="status-tag">{item.approvalStatus}</span></div>) : <p className="empty-state">No suppliers registered yet. Add your first supplier using the form.</p>}</div>}
            {tab === "members" && <div className="table-list"><div className="list-heading"><div><h2>Organization members</h2><p>Access roles are scoped to this organization</p></div></div>{members.map(item => <div className="record-row" key={item.id}><div className="record-icon">◎</div><div className="record-main"><strong>{item.name}</strong><small>{item.email}</small></div><span className="role-chip">{item.role.replace("_", " ")}</span></div>)}</div>}
          </section>
          <aside className="panel form-panel">{tab === "facilities" ? <form onSubmit={submitFacility}><h2>Register a facility</h2><p>Add a site to your organization registry.</p><label>Facility code<input required value={facility.code} onChange={e => setFacility({ ...facility, code: e.target.value })} placeholder="FAC-NORTH-01" /></label><label>Facility name<input required value={facility.name} onChange={e => setFacility({ ...facility, name: e.target.value })} placeholder="North production plant" /></label><label>Facility type<select value={facility.type} onChange={e => setFacility({ ...facility, type: e.target.value })}><option value="manufacturing">Manufacturing</option><option value="processing">Processing</option><option value="warehouse">Warehouse</option><option value="distribution">Distribution</option><option value="retail">Retail</option><option value="other">Other</option></select></label><label>Address<input required value={facility.line1} onChange={e => setFacility({ ...facility, line1: e.target.value })} placeholder="Street address" /></label><div className="form-row"><label>City<input required value={facility.city} onChange={e => setFacility({ ...facility, city: e.target.value })} placeholder="City" /></label><label>Country<input required value={facility.country} onChange={e => setFacility({ ...facility, country: e.target.value })} placeholder="Country" /></label></div><button className="primary">＋ Add facility</button></form> : tab === "suppliers" ? <form onSubmit={submitSupplier}><h2>Add a supplier</h2><p>Create a supplier master record.</p><label>Supplier code<input required value={supplier.supplierCode} onChange={e => setSupplier({ ...supplier, supplierCode: e.target.value })} placeholder="SUP-001" /></label><label>Legal name<input required value={supplier.legalName} onChange={e => setSupplier({ ...supplier, legalName: e.target.value })} placeholder="Green Valley Produce Ltd." /></label><label>Country<input required value={supplier.country} onChange={e => setSupplier({ ...supplier, country: e.target.value })} placeholder="Country" /></label><label>Risk tier<select value={supplier.riskTier} onChange={e => setSupplier({ ...supplier, riskTier: e.target.value })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select></label><button className="primary">＋ Add supplier</button></form> : <div><h2>Team access</h2><p>Members and permissions are managed by organization owners and administrators through the API.</p><div className="compliance-note"><span>✓</span><div><strong>Tenant scoped</strong><small>Member listings are restricted to your organization.</small></div></div></div>}</aside></div>
          <footer>FOODSHIELD <span>·</span> Organization identity & business registry <span className="footer-right">M2 REGISTRY</span></footer>
        </div>
      </section>
    </main>
  );
}