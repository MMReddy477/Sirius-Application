"use client";

import { useState } from "react";
import {
  Building2, CalendarDays, ChevronDown, CircleHelp, Droplets,
  LayoutDashboard, MessageSquareText, ShieldCheck, Users, Wallet,
  X, Bell, CreditCard, House, Wrench, CarFront, Phone, Search,
  ArrowUpRight, ReceiptText, IndianRupee, TriangleAlert,
  Plus, UserRound, Megaphone, LogOut
} from "lucide-react";
import { useLanguage } from "@/src/lib/language";
import CommunityDashboard from "./CommunityDashboard";

type Interface = "public" | "resident" | "admin" | "security";

const flats = [
  ["501","502","503","504"],["401","402","403","404"],["301","302","303","304"],
  ["201","202","203","204"],["101","102","103","104"],
];

const statusByFlat: Record<string,string> = {
  "501":"paid","502":"due","503":"partial","504":"not-billed",
  "401":"paid","402":"paid","403":"due","404":"paid",
  "301":"paid","302":"partial","303":"paid","304":"due",
  "201":"paid","202":"paid","203":"due","204":"paid",
  "101":"paid","102":"due","103":"paid","104":"paid",
};

function Logo({ small=false }: { small?: boolean }) {
  const { t } = useLanguage();
  return (
    <div className="logo-wrap">
      <div className={`logo-mark ${small ? "small" : ""}`}><Building2 size={small ? 18 : 22}/></div>
      <div>
        <div className="logo-name">{t("MY ABODE")}</div>
        <div className="logo-sub">{t("THE SIRIUS")}</div>
      </div>
    </div>
  );
}

export default function Home() {
  const { language, t } = useLanguage();
  const [view, setView] = useState<Interface>("public");
  const [loginOpen, setLoginOpen] = useState(false);

  return (
    <div className={view === "public" ? undefined : "app-shell"}>
      {view === "public" ? (
        <>
          <CommunityDashboard onLogin={() => setLoginOpen(true)}/>

          {loginOpen && (
            <div className="modal-backdrop" onMouseDown={() => setLoginOpen(false)}>
              <div className="login-modal" lang={language} onMouseDown={e => e.stopPropagation()}>
                <button className="modal-close" aria-label={t("Close login")} onClick={() => setLoginOpen(false)}><X size={18}/></button>
                <Logo/>
                <h2>{t("Welcome back")}</h2>
                <p>{t("Sign in to your resident portal")}</p>
                <label>{t("Email address")}<input type="email" placeholder="resident@example.com"/></label>
                <label>{t("Password")}<div className="password-input"><input type="password" placeholder="••••••••"/><CircleHelp size={16}/></div></label>
                <button className="primary wide" onClick={() => {setLoginOpen(false); setView("resident");}}>{t("Sign in")} <ArrowUpRight size={17}/></button>
                <div className="role-links"><button onClick={() => {setLoginOpen(false); setView("admin");}}>{t("Admin preview")}</button><button onClick={() => {setLoginOpen(false); setView("security");}}>{t("Security preview")}</button></div>
              </div>
            </div>
          )}
        </>
      ) : (
        <Dashboard view={view} setView={setView} />
      )}
    </div>
  );
}

function Dashboard({ view, setView }: { view: Exclude<Interface,"public">; setView:(v:Interface)=>void }) {
  const [selectedFlat,setSelectedFlat] = useState("302");
  const resident = view === "resident";
  const security = view === "security";
  const navItems = resident
    ? [[LayoutDashboard,"Overview"],[CreditCard,"Payments"],[MessageSquareText,"Complaints"],[Droplets,"Water"],[CarFront,"Visitors"],[CalendarDays,"Events"]]
    : security
      ? [[LayoutDashboard,"Overview"],[Users,"Visitors"],[CarFront,"Vehicles"],[ShieldCheck,"Security"],[MessageSquareText,"Incidents"]]
      : [[LayoutDashboard,"Overview"],[Building2,"Flats"],[Wallet,"Finances"],[ReceiptText,"Payments"],[Wrench,"Complaints"],[Megaphone,"Notices"]];

  return (
    <>
      <aside className="sidebar">
        <div className="sidebar-brand"><Logo small/><button><ChevronDown size={14}/></button></div>
        <nav className="side-nav">
          {navItems.map(([Icon,label],i) => <button className={i===0?"active":""} key={String(label)}><Icon size={18}/><span>{String(label)}</span>{i===0 && <i/>}</button>)}
        </nav>
        <div className="sidebar-bottom">
          <button><CircleHelp size={18}/><span>Help centre</span></button>
          <button onClick={() => setView("public")}><LogOut size={18}/><span>Exit portal</span></button>
        </div>
      </aside>

      <section className="workspace">
        <header className="dashboard-header">
          <button className="mobile-logo"><Logo small/></button>
          <div className="search"><Search size={17}/><input placeholder="Search flats, payments, notices..."/></div>
          <div className="header-actions">
            <button className="header-icon"><Bell size={18}/><i/></button>
            <button className="profile"><div>{resident?"RK":"AV"}</div><span><strong>{resident?"Ravi Kumar":"Arjun Varma"}</strong><small>{resident?"Flat 302":"Administrator"}</small></span><ChevronDown size={14}/></button>
          </div>
        </header>

        {resident ? (
          <ResidentDashboard/>
        ) : security ? (
          <SecurityDashboard/>
        ) : (
          <main className="dashboard-main">
            <div className="dashboard-title">
              <div><p>MONDAY, 07 DECEMBER</p><h1>Good morning, Arjun</h1></div>
              <div className="title-actions"><button className="outline"><CalendarDays size={16}/> December 2026 <ChevronDown size={14}/></button><button className="primary small"><Plus size={16}/> Quick action</button></div>
            </div>

            <div className="kpi-grid">
              {[
                ["Total flats","20","4 vacant","","Building"],
                ["Collected","₹1,84,000","+12.5% this month","green","Finance"],
                ["Pending","₹36,000","6 flats due","amber","Payments"],
                ["This month","₹1,48,500","Net surplus","green","Accounts"],
              ].map(([label,value,meta,color,kind]) => (
                <article className="kpi" key={label}>
                  <div className="kpi-head"><span>{label}</span><button>•••</button></div>
                  <strong>{value}</strong><p className={color}>{kind==="Building"?"16 occupied":meta}</p>
                </article>
              ))}
            </div>

            <div className="admin-grid">
              <section className="panel collection-panel">
                <div className="panel-head"><div><h2>Maintenance collection</h2><p>December 2026</p></div><button>Monthly <ChevronDown size={14}/></button></div>
                <div className="chart">
                  <div className="chart-lines"><i/><i/><i/><i/></div>
                  {[62,78,71,86,68,92,84].map((h,i)=><div className="bar-group" key={i}><div className="bar" style={{height:`${h}%`}}/><span>{["May","Jun","Jul","Aug","Sep","Oct","Nov"][i]}</span></div>)}
                </div>
              </section>

              <section className="panel alerts-panel">
                <div className="panel-head"><div><h2>Needs attention</h2><p>Action required</p></div><span className="count">6</span></div>
                <div className="alert-list">
                  <button><span className="alert-icon amber"><IndianRupee/></span><div><strong>6 maintenance dues</strong><small>₹36,000 outstanding</small></div><ArrowUpRight size={15}/></button>
                  <button><span className="alert-icon red"><TriangleAlert/></span><div><strong>2 open complaints</strong><small>One marked urgent</small></div><ArrowUpRight size={15}/></button>
                  <button><span className="alert-icon blue"><Droplets/></span><div><strong>Water level at 38%</strong><small>Refill recommended</small></div><ArrowUpRight size={15}/></button>
                  <button><span className="alert-icon gold"><ReceiptText/></span><div><strong>3 payments unverified</strong><small>Review proof uploads</small></div><ArrowUpRight size={15}/></button>
                </div>
              </section>
            </div>

            <section className="panel flats-panel">
              <div className="panel-head"><div><h2>Apartment overview</h2><p>Maintenance status by flat</p></div><div className="legend"><span><i className="paid-dot"/>Paid</span><span><i className="due-dot"/>Due</span><span><i className="partial-dot"/>Partial</span><span><i className="grey-dot"/>Not billed</span></div></div>
              <div className="building-view">
                <div className="floor-list">
                  {flats.map((floor,floorIndex)=><div className="floor-row" key={floorIndex}><span>F{5-floorIndex}</span><div>{floor.map(flat=><button onClick={()=>setSelectedFlat(flat)} className={`flat ${statusByFlat[flat]} ${selectedFlat===flat?"selected":""}`} key={flat}><strong>{flat}</strong><small>{statusByFlat[flat]==="paid"?"Paid":statusByFlat[flat]==="due"?"Due":statusByFlat[flat]==="partial"?"Partial":"Not billed"}</small></button>)}</div></div>)}
                </div>
                <aside className="flat-detail">
                  <div className="flat-detail-head"><div><p>FLAT</p><h3>{selectedFlat}</h3></div><span className={`status ${statusByFlat[selectedFlat]}`}>{statusByFlat[selectedFlat]==="paid"?"Paid":statusByFlat[selectedFlat]==="due"?"Due":statusByFlat[selectedFlat]==="partial"?"Partial":"Not billed"}</span></div>
                  <div className="owner"><div><UserRound size={17}/></div><span><small>Owner</small><strong>Resident record</strong></span></div>
                  <dl><div><dt>Occupancy</dt><dd>Occupied</dd></div><div><dt>Outstanding</dt><dd>{statusByFlat[selectedFlat]==="paid"?"₹0":"₹3,000"}</dd></div><div><dt>Last payment</dt><dd>06 Nov 2026</dd></div></dl>
                  <button className="primary wide">View flat details</button>
                </aside>
              </div>
            </section>
          </main>
        )}
      </section>
    </>
  );
}

function ResidentDashboard() {
  return (
    <main className="dashboard-main resident-main">
      <div className="resident-welcome">
        <div><p>RESIDENT PORTAL</p><h1>Welcome, Resident</h1></div>
        <button className="resident-language" aria-label="Change language">English తెలుగు</button>
      </div>
      <section className="bill-card">
        <div className="bill-copy"><p>Monthly maintenance due</p><h2>₹2,000</h2><span>December 2026</span></div>
        <div className="bill-actions"><span className="due-status"><i/>Payment pending</span></div>
        <button className="resident-pay">Pay Maintenance <ArrowUpRight size={16}/></button>
      </section>
      <div className="quick-grid">
        {[[CreditCard,"Payments"],[MessageSquareText,"Complaints"],[Users,"Visitors"],[Megaphone,"Notices"],[Droplets,"Water"],[Wallet,"Accounts"],[House,"Parking"],[CalendarDays,"Events"],[Phone,"Emergency"]].map(([Icon,label])=>(
          <button className="quick-action" key={String(label)}><span><Icon size={21}/></span><strong>{String(label)}</strong></button>
        ))}
      </div>
      <section className="panel resident-notices resident-updates">
        <div className="panel-head"><div><h2>Community updates</h2></div></div>
        <article><span><Droplets size={18}/></span><div><h3>Water tank cleaning</h3><p>Sunday · 10 AM</p></div></article>
      </section>
      <nav className="resident-bottom-nav" aria-label="Resident navigation">
        <button className="active"><House size={20}/><span>Home</span></button>
        <button><CreditCard size={20}/><span>Payments</span></button>
        <button><Megaphone size={20}/><span>Updates</span></button>
        <button><UserRound size={20}/><span>Profile</span></button>
      </nav>
    </main>
  );
}

function SecurityDashboard() {
  return (
    <main className="dashboard-main">
      <div className="dashboard-title"><div><p>SECURITY CONTROL</p><h1>Good morning</h1></div><button className="primary small"><Plus size={16}/> Add visitor</button></div>
      <div className="kpi-grid security-kpis">{[["Visitors today","24","+4 since yesterday"],["Inside premises","8","Live occupancy"],["Vehicles","31","Approved entries"],["Incidents","0","No open alerts"]].map(([a,b,c])=><article className="kpi" key={a}><span>{a}</span><strong>{b}</strong><p className="green">{c}</p></article>)}</div>
      <section className="panel visitor-panel"><div className="panel-head"><div><h2>Recent visitors</h2><p>Live entry log</p></div><button>View all</button></div>
        {[["Amit Sharma","Food delivery","302","Inside","10:42"],["Priya Menon","Guest","501","Checked out","10:18"],["Electrician","Service","Common","Inside","09:55"]].map(row=><div className="visitor-row" key={row[0]}><div className="visitor-avatar"><UserRound/></div><div><strong>{row[0]}</strong><small>{row[1]}</small></div><span>Flat {row[2]}</span><b className={row[3]==="Inside"?"inside":"out"}>{row[3]}</b><time>{row[4]}</time><button>View</button></div>)}
      </section>
    </main>
  );
}
