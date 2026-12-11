import {NextRequest,NextResponse} from "next/server";
import {createClient} from "@supabase/supabase-js";
export const runtime="nodejs";
const cleanText=(value:unknown,max:number)=>typeof value==="string"?value.trim().slice(0,max):"";
export async function POST(request:NextRequest){
 try{
  const origin=request.headers.get("origin");
  if(origin&&new URL(origin).origin!==request.nextUrl.origin)return NextResponse.json({error:"Permintaan tidak valid."},{status:403});
  const body=await request.json();
  if(cleanText(body?.website,200))return NextResponse.json({ok:true});
  const fullName=cleanText(body?.full_name,120);
  const whatsappNumber=cleanText(body?.whatsapp_number,24).replace(/\D/g,"");
  const promoConsent=body?.promo_consent===true;
  const eventDate=body?.event_date===null||body?.event_date===""?null:cleanText(body?.event_date,10);
  const items=Array.isArray(body?.items)?body.items:[];
  if(fullName.length<2)return NextResponse.json({error:"Nama lengkap wajib diisi."},{status:400});
  if(!/^\d{8,15}$/.test(whatsappNumber))return NextResponse.json({error:"Nomor WhatsApp harus berisi 8–15 digit angka."},{status:400});
  if(eventDate&&!/^\d{4}-\d{2}-\d{2}$/.test(eventDate))return NextResponse.json({error:"Format tanggal acara tidak valid."},{status:400});
  if(!items.length||items.length>10)return NextResponse.json({error:"Pilih minimal 1 dan maksimal 10 koleksi."},{status:400});
  const normalized=items.map((item:any)=>({collection_id:cleanText(item?.collection_id,50),size:cleanText(item?.size,20)}));
  if(normalized.some((item:any)=>!item.collection_id))return NextResponse.json({error:"Detail koleksi tidak lengkap. Silakan muat ulang katalog dan coba lagi."},{status:400});
  const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey=process.env.SUPABASE_SECRET_KEY;
  if(!supabaseUrl||!secretKey){console.error("NUSSA public inquiry endpoint is missing server Supabase configuration.");return NextResponse.json({error:"Layanan pengajuan sedang disiapkan. Silakan hubungi Admin NUSSA melalui WhatsApp."},{status:503});}
  const supabase=createClient(supabaseUrl,secretKey,{auth:{autoRefreshToken:false,persistSession:false}});
  const ids=Array.from(new Set(normalized.map((item:any)=>item.collection_id)));
  const {data:collections,error:collectionError}=await supabase.from("collections").select("id,name,sku,category,size,color,package_type,included,is_published,status,stock").in("id",ids);
  if(collectionError||!collections||collections.length!==ids.length)return NextResponse.json({error:"Salah satu koleksi tidak ditemukan. Silakan muat ulang katalog."},{status:400});
  const byId=new Map(collections.map((item:any)=>[item.id,item]));
  for(const item of normalized){
   const collection:any=byId.get(item.collection_id);
   const sizes=cleanText(collection?.size,100).split(",").map((s:string)=>s.trim().toUpperCase()).filter(Boolean);
   if(!collection||collection.is_published!==true||collection.status!=="Tersedia"||Number(collection.stock||0)<1||(item.size.toUpperCase()!=="BELUM DITENTUKAN"&&!sizes.includes(item.size.toUpperCase())))return NextResponse.json({error:"Salah satu koleksi atau ukuran sudah tidak tersedia. Silakan muat ulang katalog."},{status:409});
  }
  const rpcItems=normalized.map((item:any)=>{const c:any=byId.get(item.collection_id);return {collection_id:c.id,product_name:c.name,category:c.category,size:item.size.toUpperCase()==="BELUM DITENTUKAN"?null:item.size.toUpperCase(),color:c.color||null,package_type:c.package_type||c.included||null,notes:"Pengajuan dikirim melalui form katalog publik."};});
  const {data,error}=await supabase.rpc("nussa_create_inquiries",{p_full_name:fullName,p_whatsapp_number:whatsappNumber,p_promo_consent:promoConsent,p_event_date:eventDate,p_items:rpcItems,p_notes:"Pengajuan dikirim melalui form katalog publik."});
  if(error||!data){console.error("NUSSA atomic public inquiry failed:",error?.message);return NextResponse.json({error:"Pengajuan belum dapat disimpan. Silakan coba kembali atau hubungi Admin NUSSA."},{status:500});}
  return NextResponse.json({ok:true,customer_id:data.customer_id,inquiry_count:data.inquiry_ids?.length||0},{status:201});
 }catch(error){console.error("NUSSA public inquiry error:",error);return NextResponse.json({error:"Terjadi kesalahan. Silakan coba kembali."},{status:400});}
}
