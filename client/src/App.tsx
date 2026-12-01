const metrics = [
  { label: "Open inspections", value: "18", note: "6 due today", tone: "amber" },
  { label: "Active batches", value: "246", note: "Across 12 facilities", tone: "green" },
  { label: "Supplier compliance", value: "96.4%", note: "+2.1% this month", tone: "blue" },
  { label: "Open corrective actions", value: "07", note: "2 high priority", tone: "rose" }
];

const activities = [
  { time: "09:42", title: "Cold-chain temperature deviation", detail: "Batch FS-24081 · Distribution centre 03", status: "Investigating" },
  { time: "08:55", title: "Supplier certificate renewed", detail: "Green Valley Produce · Supplier record", status: "Verified" },
  { time: "08:20", title: "HACCP inspection completed", detail: "Packaging line B · Facility North", status: "Passed" },
  { time: "Yesterday", title: "Corrective action assigned", detail: "Sanitation finding · Facility West", status: "Assigned" }
];

export default function App() {
  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">F</span><span>foodshield<small>QUALITY OPERATIONS</small></span></div>
        <div className="workspace-label">WORKSPACE</div>
        <nav>
          <a className="active" href="#overview">◫ <span>Overview</span></a>
          <a href="#traceability">⌁ <span>Traceability</span></a>
          <a href="#inspections">☷ <span>Inspections</span></a>
          <a href="#suppliers">♧ <span>Suppliers</span></a>
          <a href="#corrective">◎ <span>Corrective actions</span></a>
          <a href="#recalls">↗ <span>Recalls</span></a>
        </nav>
        <div className="sidebar-bottom"><div className="avatar">QA</div><div><strong>Quality team</strong><small>Operations workspace</small></div></div>
      </aside>
      <section className="main">
        <header className="topbar"><div><span className="crumb">Workspace</span><span className="slash">/</span><strong>Overview</strong></div><div className="top-actions"><span className="status-dot"></span><span>System operational</span><button aria-label="Notifications">♧</button><div className="profile">QA</div></div></header>
        <div className="content">
          <div className="page-heading"><div><p className="eyebrow">TUESDAY, DECEMBER 01, 2026</p><h1>Food safety, in control.</h1><p className="subheading">A clear view of quality, compliance and product integrity across your operation.</p></div><button className="primary">＋ Create inspection</button></div>
          <div className="metrics">{metrics.map((metric) => <article className="metric" key={metric.label}><div className="metric-top"><span>{metric.label}</span><i className={metric.tone}></i></div><strong>{metric.value}</strong><small>{metric.note}</small></article>)}</div>
          <div className="section-grid">
            <section className="panel activity-panel"><div className="panel-heading"><div><h2>Operational activity</h2><p>Latest quality and compliance events</p></div><button className="text-button">View all ↗</button></div><div className="activity-list">{activities.map((item) => <div className="activity" key={item.title}><time>{item.time}</time><div className="activity-copy"><strong>{item.title}</strong><small>{item.detail}</small></div><span className={`pill ${item.status.toLowerCase().replace(" ", "-")}`}>{item.status}</span></div>)}</div></section>
            <section className="panel focus-panel"><div className="panel-heading"><div><h2>Quality focus</h2><p>Items that need attention</p></div><span className="focus-icon">◎</span></div><div className="focus-item"><span className="focus-number">03</span><div><strong>Temperature exceptions</strong><small>Review readings outside safe range</small></div><span>›</span></div><div className="focus-item"><span className="focus-number">02</span><div><strong>Supplier documents</strong><small>Certificates nearing expiry</small></div><span>›</span></div><div className="focus-item"><span className="focus-number">02</span><div><strong>Corrective actions</strong><small>High-priority actions overdue</small></div><span>›</span></div><div className="compliance-note"><span>✓</span><div><strong>Compliance snapshot</strong><small>Core controls are being monitored. Connect operational data sources to activate live reporting.</small></div></div></section>
          </div>
          <footer>FOODSHIELD <span>·</span> Food safety & quality assurance workspace <span className="footer-right">FOUNDATION PREVIEW</span></footer>
        </div>
      </section>
    </main>
  );
}