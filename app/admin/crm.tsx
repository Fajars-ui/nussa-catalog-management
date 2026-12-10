"use client";
import {useEffect,useMemo,useState} from "react";
import {supabase} from "@/lib/supabase";
import NussaFinance from "./finance";

type Customer={id:string;full_name:string;whatsapp_number:string;promo_consent:boolean;promo_consent_at:string|null;created_at:string;updated_at:string};
type Inquiry={id:string;customer_id:string;inquiry_date:string;collection_id:string|null;product_name:string|null;category:string|null;size:string|null;color:string|null;package_type:string|null;event_date:string|null;promo_consent:boolean|null;promo_consent_at:string|null;status:string;notes:string|null;created_at:string;updated_at:string};
type Collection={id:string;name:string;sku:string;category:string;size:string|null;color:string|null;package_type:string|null};
const STATUSES=["Pengajuan Baru","Dalam Proses","Menunggu Konfirmasi","Berhasil Sewa","Batal"];
const EMPTY={full_name:"",whatsapp_number:"",promo_consent:false,collection_id:"",product_name:"",category:"",size:"",color:"",package_type:"",event_date:"",status:"Pengajuan Baru",notes:""};
const digits=(v:string)=>v.replace(/\D/g,"");
const dateLabel=(v?:string|null)=>v?new Date(v).toLocaleDateString("id-ID",{day:"2-digit",month:"short",year:"numeric"}):"—";
const localDate=(d:Date)=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Pontianak",year:"numeric",month:"2-digit",day:"2-digit"}).format(d);

export default function NussaCRM(){
 const [customers,setCustomers]=useState<Customer[]>([]);
 const [inquiries,setInquiries]=useState<Inquiry[]>([]);
 const [collections,setCollections]=useState<Collection[]>([]);
 const [form,setForm]=useState(EMPTY);
 const [query,setQuery]=useState("");
 const [statusFilter,setStatusFilter]=useState("Semua Status");
 const [view,setView]=useState<"dashboard"|"pengajuan"|"pelanggan"|"keuangan"|"laporan">("dashboard");
 const [period,setPeriod]=useState("month");
 const [customFrom,setCustomFrom]=useState(localDate(new Date(new Date().getFullYear(),new Date().getMonth(),1)));
 const [customTo,setCustomTo]=useState(localDate(new Date()));
 const [selectedCustomer,setSelectedCustomer]=useState<string|null>(null);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [message,setMessage]=useState("");

 async function loadData(){
  setLoading(true);
  const [c,i,k]=await Promise.all([
   supabase.from("nussa_customers").select("*").order("updated_at",{ascending:false}),
   supabase.from("nussa_inquiries").select("*").order("inquiry_date",{ascending:false}),
   supabase.from("collections").select("id,name,sku,category,size,color,package_type").order("name")
  ]);
  const error=c.error||i.error||k.error;
  if(error)setMessage(error.message);
  setCustomers((c.data||[]) as Customer[]);
  setInquiries((i.data||[]) as Inquiry[]);
  setCollections((k.data||[]) as Collection[]);
  setLoading(false);
 }
 useEffect(()=>{void loadData()},[]);
 const customerById=useMemo(()=>{const map=new Map<string,Customer>();customers.forEach(customer=>map.set(customer.id,customer));return map},[customers]);
 const dateRange=useMemo(()=>{const now=new Date();const end=localDate(now);if(period==="custom")return {from:customFrom,to:customTo};if(period==="7"){const d=new Date(now);d.setDate(d.getDate()-6);return {from:localDate(d),to:end}}if(period==="30"){const d=new Date(now);d.setDate(d.getDate()-29);return {from:localDate(d),to:end}}return {from:localDate(new Date(now.getFullYear(),now.getMonth(),1)),to:end}},[period,customFrom,customTo]);
 const periodInquiries=useMemo(()=>inquiries.filter(x=>x.inquiry_date.slice(0,10)>=dateRange.from&&x.inquiry_date.slice(0,10)<=dateRange.to),[inquiries,dateRange]);
 const visibleInquiries=useMemo(()=>{
  const term=query.trim().toLowerCase();
  return periodInquiries.filter(item=>{
   const customer=customerById.get(item.customer_id);
   const haystack=[customer?.full_name,customer?.whatsapp_number,item.product_name,item.category,item.size,item.color,item.notes].join(" ").toLowerCase();
   return (statusFilter==="Semua Status"||item.status===statusFilter)&&(!selectedCustomer||item.customer_id===selectedCustomer)&&(!term||haystack.includes(term));
  });
 },[periodInquiries,customerById,query,statusFilter,selectedCustomer]);
 const visibleCustomers=useMemo(()=>customers.filter(x=>!query.trim()||(x.full_name+" "+x.whatsapp_number).toLowerCase().includes(query.trim().toLowerCase())),[customers,query]);
 const counts=useMemo(()=>({
  total:periodInquiries.length,
  fresh:periodInquiries.filter(x=>x.status==="Pengajuan Baru").length,
  process:periodInquiries.filter(x=>x.status==="Dalam Proses").length,
  waiting:periodInquiries.filter(x=>x.status==="Menunggu Konfirmasi").length,
  rented:periodInquiries.filter(x=>x.status==="Berhasil Sewa").length
 }),[periodInquiries]);

 function updatePhone(value:string){
  const phone=digits(value);
  const existing=customers.find(x=>x.whatsapp_number===phone);
  setForm(old=>({...old,whatsapp_number:phone,full_name:existing?.full_name||old.full_name,promo_consent:existing?.promo_consent??old.promo_consent}));
 }
 function chooseCollection(id:string){
  const item=collections.find(x=>x.id===id);
  setForm(old=>({...old,collection_id:id,product_name:item?.name||old.product_name,category:item?.category||old.category,size:item?.size||old.size,color:item?.color||old.color,package_type:item?.package_type||old.package_type}));
 }
 async function createInquiry(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();
  const phone=digits(form.whatsapp_number);
  if(phone.length<8||phone.length>15){setMessage("Gunakan nomor WhatsApp dengan kode negara, misalnya 628...");return}
  if(!form.full_name.trim()){setMessage("Nama pelanggan perlu diisi.");return}
  setSaving(true);setMessage("Menyimpan pelanggan dan pengajuan...");
  try{
   const {data:customer,error:customerError}=await supabase.from("nussa_customers").upsert({
    full_name:form.full_name.trim(),whatsapp_number:phone,promo_consent:form.promo_consent,
    promo_consent_at:form.promo_consent?new Date().toISOString():null,updated_at:new Date().toISOString()
   },{onConflict:"whatsapp_number"}).select("*").single();
   if(customerError)throw customerError;
   const {error:inquiryError}=await supabase.from("nussa_inquiries").insert({
    customer_id:customer.id,collection_id:form.collection_id||null,product_name:form.product_name.trim()||null,
    category:form.category||null,size:form.size.trim()||null,color:form.color.trim()||null,
    package_type:form.package_type||null,event_date:form.event_date||null,
    promo_consent:form.promo_consent,promo_consent_at:form.promo_consent?new Date().toISOString():null,
    status:form.status,notes:form.notes.trim()||null
   });
   if(inquiryError)throw inquiryError;
   setForm(EMPTY);setSelectedCustomer(null);setMessage("Pengajuan tersimpan. Riwayat sebelumnya tetap dipertahankan.");
   await loadData();
  }catch(error:any){setMessage(error.message||"Gagal menyimpan pengajuan.")}
  finally{setSaving(false)}
 }
 async function updateStatus(id:string,status:string){
  const {error}=await supabase.from("nussa_inquiries").update({status,updated_at:new Date().toISOString()}).eq("id",id);
  if(error)setMessage(error.message);
  else{setInquiries(old=>old.map(x=>x.id===id?{...x,status}:x));setMessage("Status pengajuan diperbarui.")}
 }
 function exportCSV(){
  const rows=[["Tanggal Pengajuan","Nama","WhatsApp","Produk/Kategori","Ukuran","Warna","Tanggal Acara","Persetujuan Promo Pengajuan","Status","Catatan"],
   ...visibleInquiries.map(x=>{const c=customerById.get(x.customer_id);return [dateLabel(x.inquiry_date),c?.full_name||"",c?.whatsapp_number||"",x.product_name||x.category||"",x.size||"",x.color||"",x.event_date||"",x.promo_consent===true?"Menyetujui":x.promo_consent===false?"Tidak menyetujui":"Belum tercatat",x.status,x.notes||""]})];
  const csv=rows.map(row=>row.map(cell=>'"'+String(cell??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8;"}));
  const a=document.createElement("a");a.href=url;a.download="database-pelanggan-nussa.csv";a.click();URL.revokeObjectURL(url);
 }
 const inquiryCount=(id:string)=>inquiries.filter(x=>x.customer_id===id).length;

 return <div className="nussa-crm">
  <div className="ncrm-intro"><div><span className="eyebrow">DATABASE PELANGGAN</span><h2>CRM NUSSA</h2><p>Catat seluruh konsultasi dan pengajuan sewa, termasuk yang belum menjadi transaksi.</p></div><button className="btn" type="button" onClick={loadData} disabled={loading}>↻ Muat ulang</button></div>
  <div className="ncrm-period-toolbar"><div className="ncrm-period-presets">{[["7","7 Hari"],["30","30 Hari"],["month","Bulan Berjalan"],["custom","Rentang Tanggal"]].map(([v,label])=><button type="button" key={v} className={period===v?"active":""} onClick={()=>setPeriod(v)}>{label}</button>)}</div>{period==="custom"&&<div className="ncrm-custom-range"><label>Dari <input type="date" value={customFrom} onChange={e=>setCustomFrom(e.target.value)}/></label><label>Sampai <input type="date" min={customFrom} value={customTo} onChange={e=>setCustomTo(e.target.value)}/></label></div>}<small>{dateRange.from} s.d. {dateRange.to}</small></div>
  {view==="dashboard"&&<div className="ncrm-stats">
   <article><span>Total Pengajuan</span><b>{counts.total}</b></article><article><span>Pengajuan Baru</span><b>{counts.fresh}</b></article><article><span>Dalam Proses</span><b>{counts.process}</b></article><article><span>Menunggu Konfirmasi</span><b>{counts.waiting}</b></article><article><span>Berhasil Sewa</span><b>{counts.rented}</b></article><article><span>Total Pelanggan</span><b>{customers.length}</b></article>
  </div>}

  {view==="dashboard"&&<div className="panel"><h3>Dashboard CRM NUSSA</h3><p className="muted">Ringkasan pengajuan pada periode yang dipilih. Gunakan navigasi bawah untuk membuka data pelanggan, transaksi, dan laporan.</p><div className="ncrm-dashboard-actions"><button className="btn primary" onClick={()=>setView("pengajuan")}>Catat Pengajuan</button><button className="btn" onClick={()=>setView("keuangan")}>Buka Keuangan</button></div></div>}
  {view==="dashboard"&&<NussaFinance page="dashboard" from={dateRange.from} to={dateRange.to}/>}
  {view==="pengajuan"&&<><div className="panel ncrm-form-panel">
   <h3>Catat Pengajuan Pelanggan</h3><p className="muted">Nomor WhatsApp diambil dari percakapan Admin. Pelanggan tidak perlu diminta mengirim ulang nomornya.</p>
   <form onSubmit={createInquiry}><div className="admin-form-grid">
    <label className="admin-field"><span>Nomor WhatsApp pelanggan</span><input inputMode="numeric" value={form.whatsapp_number} onChange={e=>updatePhone(e.target.value)} placeholder="628xxxxxxxxxx" required/></label>
    <label className="admin-field"><span>Nama pelanggan</span><input value={form.full_name} onChange={e=>setForm({...form,full_name:e.target.value})} placeholder="Nama sesuai percakapan" required/></label>
    <label className="admin-field wide"><span>Koleksi yang ditanyakan (opsional)</span><select value={form.collection_id} onChange={e=>chooseCollection(e.target.value)}><option value="">Tidak memilih koleksi tertentu</option>{collections.map(x=><option key={x.id} value={x.id}>{x.name+" · "+x.sku}</option>)}</select></label>
    <label className="admin-field"><span>Nama produk / kebutuhan</span><input value={form.product_name} onChange={e=>setForm({...form,product_name:e.target.value})} placeholder="Contoh: Baju adat Melayu"/></label>
    <label className="admin-field"><span>Kategori</span><select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}><option value="">Pilih kategori</option>{["Melayu","Dayak","Jawa","Bali","Nusantara Lainnya"].map(x=><option key={x}>{x}</option>)}</select></label>
    <label className="admin-field"><span>Ukuran</span><input value={form.size} onChange={e=>setForm({...form,size:e.target.value})} placeholder="Contoh: L / XL"/></label>
    <label className="admin-field"><span>Warna</span><input value={form.color} onChange={e=>setForm({...form,color:e.target.value})} placeholder="Warna yang diminta"/></label>
    <label className="admin-field"><span>Kelengkapan</span><select value={form.package_type} onChange={e=>setForm({...form,package_type:e.target.value})}><option value="">Belum ditentukan</option>{["1 Set Baju","1 Set Baju+Aksesoris Lengkap","Atasan","Bawahan","Kain","Aksesoris"].map(x=><option key={x}>{x}</option>)}</select></label>
    <label className="admin-field"><span>Tanggal acara (opsional)</span><input type="date" value={form.event_date} onChange={e=>setForm({...form,event_date:e.target.value})}/></label>
    <label className="admin-field"><span>Status pengajuan</span><select value={form.status} onChange={e=>setForm({...form,status:e.target.value})}>{STATUSES.map(x=><option key={x}>{x}</option>)}</select></label>
    <label className="admin-field wide"><span>Catatan admin</span><textarea rows={3} value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})} placeholder="Detail kebutuhan atau tindak lanjut..."/></label>
   </div>
   <label className="ncrm-consent"><input type="checkbox" checked={form.promo_consent} onChange={e=>setForm({...form,promo_consent:e.target.checked})}/><span>Pelanggan menyetujui menerima informasi promo NUSSA melalui WhatsApp.</span></label>
   <div className="ncrm-form-actions"><button className="btn primary" disabled={saving}>{saving?"Menyimpan...":"Simpan Pengajuan"}</button><button className="btn" type="button" onClick={()=>setForm(EMPTY)}>Kosongkan Form</button></div>
   </form>
  </div>
  <div className="panel ncrm-list-panel">
   <div className="ncrm-toolbar"><div className="ncrm-view-switch"><button type="button" className={view==="pengajuan"?"active":""} onClick={()=>setView("pengajuan")}>Pengajuan ({inquiries.length})</button><button type="button" className={view==="pelanggan"?"active":""} onClick={()=>{setView("pelanggan");setSelectedCustomer(null)}}>Pelanggan ({customers.length})</button></div><button type="button" className="btn" onClick={exportCSV}>Ekspor CSV</button></div>
   <div className="ncrm-filters"><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Cari nama, WhatsApp, koleksi, kategori..."/>{view==="pengajuan"&&<select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option>Semua Status</option>{STATUSES.map(x=><option key={x}>{x}</option>)}</select>}{selectedCustomer&&<button type="button" className="btn" onClick={()=>setSelectedCustomer(null)}>Hapus filter pelanggan</button>}</div>
   {loading?<p className="muted">Memuat database pelanggan...</p>:view==="pengajuan"?(
    <div className="ncrm-table-wrap"><table className="ncrm-table"><thead><tr><th>Tanggal</th><th>Pelanggan</th><th>Kebutuhan</th><th>Tanggal Acara</th><th>Ukuran/Warna</th><th>Persetujuan Promo</th><th>Status</th><th>Catatan</th></tr></thead><tbody>
     {visibleInquiries.map(x=>{const c=customerById.get(x.customer_id);return <tr key={x.id}><td>{dateLabel(x.inquiry_date)}</td><td><b>{c?.full_name||"Nama belum diisi"}</b><small>{c?.whatsapp_number||"—"}</small><button className="ncrm-link" type="button" onClick={()=>{setView("pengajuan");setSelectedCustomer(x.customer_id)}}>Lihat riwayat pelanggan</button></td><td>{x.product_name||"Konsultasi umum"}<small>{x.category||"Kategori belum ditentukan"}</small></td><td>{dateLabel(x.event_date)}</td><td>{x.size||"—"}<small>{x.color||"—"}</small></td><td><span className={x.promo_consent===true?"ncrm-consent-yes":x.promo_consent===false?"ncrm-consent-no":"ncrm-consent-unknown"}>{x.promo_consent===true?"Menyetujui":x.promo_consent===false?"Tidak menyetujui":"Belum tercatat"}</span></td><td><select className="ncrm-status" value={x.status} onChange={e=>updateStatus(x.id,e.target.value)}>{STATUSES.map(s=><option key={s}>{s}</option>)}</select></td><td>{x.notes||"—"}</td></tr>})}
     {visibleInquiries.length===0&&<tr><td colSpan={8} className="ncrm-empty">Belum ada pengajuan yang sesuai.</td></tr>}
    </tbody></table></div>
   ):(
    <div className="ncrm-table-wrap"><table className="ncrm-table"><thead><tr><th>Nama pelanggan</th><th>WhatsApp</th><th>Jumlah pengajuan</th><th>Persetujuan promo (profil)</th><th>Terdaftar</th><th>Riwayat</th></tr></thead><tbody>
     {visibleCustomers.map(c=><tr key={c.id}><td><b>{c.full_name}</b></td><td>{c.whatsapp_number}</td><td>{inquiryCount(c.id)}</td><td><span className={c.promo_consent?"ncrm-consent-yes":"ncrm-consent-no"}>{c.promo_consent?"Menyetujui":"Belum menyetujui"}</span></td><td>{dateLabel(c.created_at)}</td><td><button className="ncrm-link" type="button" onClick={()=>{setView("pengajuan");setSelectedCustomer(c.id)}}>Lihat pengajuan</button></td></tr>)}
     {visibleCustomers.length===0&&<tr><td colSpan={6} className="ncrm-empty">Pelanggan belum ditemukan.</td></tr>}
    </tbody></table></div>
   )}
  </div>
  </>}
  {view==="pelanggan"&&<div className="panel ncrm-list-panel"><div className="ncrm-toolbar"><h3>Database Pelanggan ({customers.length})</h3></div><div className="ncrm-filters"><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Cari nama atau WhatsApp..."/></div><div className="ncrm-table-wrap"><table className="ncrm-table"><thead><tr><th>Nama</th><th>WhatsApp</th><th>Jumlah Pengajuan</th><th>Persetujuan Promo</th><th>Terdaftar</th><th>Riwayat</th></tr></thead><tbody>{visibleCustomers.map(c=><tr key={c.id}><td>{c.full_name}</td><td>{c.whatsapp_number}</td><td>{inquiryCount(c.id)}</td><td>{c.promo_consent?"Menyetujui":"Belum menyetujui"}</td><td>{dateLabel(c.created_at)}</td><td><button className="ncrm-link" onClick={()=>{setSelectedCustomer(c.id);setView("pengajuan")}}>Lihat pengajuan</button></td></tr>)}</tbody></table></div></div>}
  {(view==="keuangan"||view==="laporan")&&<NussaFinance page={view} from={dateRange.from} to={dateRange.to}/>}
  {message&&<p className="admin-message">{message}</p>}
  <nav className="ncrm-bottom-nav" aria-label="Navigasi CRM">{[["dashboard","Dashboard"],["pengajuan","Pengajuan"],["pelanggan","Pelanggan"],["keuangan","Keuangan"],["laporan","Laporan"]].map(([id,label])=><button type="button" key={id} className={view===id?"active":""} onClick={()=>{setView(id as any);setMessage("");if(id!=="pengajuan")setSelectedCustomer(null)}}><span>{id==="dashboard"?"⌂":id==="pengajuan"?"＋":id==="pelanggan"?"♙":id==="keuangan"?"↔":"▤"}</span>{label}</button>)}</nav>
  <p className="ncrm-footnote">Riwayat pengajuan tidak menyediakan tombol hapus. Izin promosi disimpan terpisah dari status transaksi.</p>
 </div>;
}
