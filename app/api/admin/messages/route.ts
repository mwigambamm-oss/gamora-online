import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { isVerifiedAdmin } from "@/lib/server/admin-auth";

export async function GET(){
  if (!(await isVerifiedAdmin())) return NextResponse.json({ error: "Admin access is required." }, { status: 403 });

  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .order("created_at", { ascending:false });


  if(error){
    return NextResponse.json(
      {error:error.message},
      {status:500}
    );
  }


  return NextResponse.json(data);

}
