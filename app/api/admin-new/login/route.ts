import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

export async function POST(request: Request) {
  try {
    const { email, password } = await request.json();

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required." },
        { status: 400 }
      );
    }

    const response = NextResponse.json({ success: true });

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      {
        cookies: {
          getAll() {
            return [];
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) => {
              response.cookies.set(name, value, options);
            });
          },
        },
      }
    );

    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 401 }
      );
    }

    const { data: { user } } = await supabase.auth.getUser();
    if (user?.email?.trim().toLowerCase() !== "officialgamoraonline@gmail.com") {
      await supabase.auth.signOut();
      return NextResponse.json({ error: "This account is not authorized for the Admin Portal." }, { status: 403 });
    }

    return response;
  } catch {
    return NextResponse.json(
      { error: "Unable to connect to authentication service." },
      { status: 500 }
    );
  }
}
