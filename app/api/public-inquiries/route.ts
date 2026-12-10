import {NextRequest,NextResponse} from "next/server";
import {createClient} from "@supabase/supabase-js";
export const runtime="nodejs";
const allowedCategories=["Melayu","Dayak","Jawa","Bali","Nusantara Lainnya"];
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
  const normalized: {collection_id:string;size:string}[]=items.map((item:any)=>({collection_id:cleanText(item?.collection_id,50),size:cleanText(item?.size,20)}));
  if(normalized.some(item=>!item.collection_id))return NextResponse.json({error:"Detail koleksi tidak lengkap. Silakan muat ulang katalog dan coba lagi."},{status:400});
  const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey=process.env.SUPABASE_SECRET_KEY;
  if(!supabaseUrl||!secretKey){console.error("NUSSA public inquiry endpoint is missing server Supabase configuration.");return NextResponse.json({error:"Layanan pengajuan sedang disiapkan. Silakan hubungi Admin NUSSA melalui WhatsApp."},{status:503});}
  const supabase=createClient(supabaseUrl,secretKey,{auth:{autoRefreshToken:false,persistSession:false}});
  const collectionIds=Array.from(new Set(normalized.map(item=>item.collection_id)));
  const {data:collections,error:collectionError}=await supabase.from("collections").select("id,name,sku,category,size,color,package_type,included,is_published,status,stock").in("id",collectionIds);
  if(collectionError){
   console.error("NUSSA public inquiry collection query failed:",{
    errorCode:collectionError.code||null,
    requestedCount:collectionIds.length
   });
   return NextResponse.json({error:"Salah satu koleksi tidak ditemukan. Silakan muat ulang katalog."},{status:400});
  }
  if(!collections||collections.length!==collectionIds.length){
   console.error("NUSSA public inquiry collection count mismatch:",{
    requestedCount:collectionIds.length,
    foundCount:collections?.length??0,
    returnedDataIsNull:collections===null
   });
   return NextResponse.json({error:"Salah satu koleksi tidak ditemukan. Silakan muat ulang katalog."},{status:400});
  }
  console.info("NUSSA public inquiry collection lookup succeeded:",{
   requestedCount:collectionIds.length,
   foundCount:collections.length
  });
  const collectionById=new Map(collections.map((item:any)=>[item.id,item]));
  for(const item of normalized){
   const collection:any=collectionById.get(item.collection_id);
   const validSizes=cleanText(collection?.size,100).split(",").map((size:string)=>size.trim().toUpperCase()).filter(Boolean);
   if(!collection||collection.is_published!==true||collection.status!=="Tersedia"||Number(collection.stock||0)<1||(item.size.toUpperCase()!=="BELUM DITENTUKAN"&&!validSizes.includes(item.size.toUpperCase())))return NextResponse.json({error:"Salah satu koleksi atau ukuran sudah tidak tersedia. Silakan muat ulang katalog."},{status:409});
  }
  const fullPhone=whatsappNumber;
  const customerPayload:any={full_name:fullName,whatsapp_number:fullPhone};
  if(promoConsent){customerPayload.promo_consent=true;customerPayload.promo_consent_at=new Date().toISOString();}
  const {data:customer,error:customerError}=await supabase.from("nussa_customers").upsert(customerPayload,{onConflict:"whatsapp_number"}).select("id").single();
  if(customerError||!customer){console.error("NUSSA customer upsert failed:",customerError?.message);return NextResponse.json({error:"Data pelanggan belum dapat disimpan. Silakan coba kembali."},{status:500});}
  const promoConsentAt=promoConsent?new Date().toISOString():null;
  const rows=normalized.map(item=>{const collection:any=collectionById.get(item.collection_id);return {customer_id:customer.id,collection_id:collection.id,product_name:collection.name,category:collection.category,size:item.size.toUpperCase()==="BELUM DITENTUKAN"?null:item.size.toUpperCase(),color:collection.color||null,package_type:collection.package_type||collection.included||null,event_date:eventDate,promo_consent:promoConsent,promo_consent_at:promoConsentAt,status:"Pengajuan Baru",notes:"Pengajuan dikirim melalui form katalog publik."}});
  const {data:inquiries,error:inquiryError}=await supabase.from("nussa_inquiries").insert(rows).select("id");
  if(inquiryError||!inquiries){console.error("NUSSA inquiry insert failed:",inquiryError?.message);return NextResponse.json({error:"Profil pelanggan tersimpan, tetapi pengajuan belum lengkap. Silakan kirim ulang atau hubungi Admin NUSSA."},{status:500});}
  return NextResponse.json({ok:true,customer_id:customer.id,inquiry_count:inquiries.length},{status:201});
 }catch(error){console.error("NUSSA public inquiry error:",error);return NextResponse.json({error:"Terjadi kesalahan. Silakan coba kembali."},{status:400});}
}
