
import { NextResponse } from "next/server";
import { Resend } from "resend";
import { isVerifiedAdmin } from "@/lib/server/admin-auth";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { readLimitedBody } from "@/lib/server/read-limited-body";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[character];
  });
}

export async function POST(req: Request) {
  try {
    if (!(await isVerifiedAdmin())) return NextResponse.json({ error: "Admin access is required." }, { status: 403 });
    const rate = await enforceRateLimit(req, "admin-message-reply", 20, 3600);
    if (!rate.allowed) return NextResponse.json({ error: "Too many messages. Try again later." }, { status: 429, headers: { "Retry-After": String(rate.retryAfter) } });
    const rawBody = await readLimitedBody(req, 32 * 1024);
    if (rawBody === null) return NextResponse.json({ error: "Message is too large." }, { status: 413 });
    const { email, reply } = JSON.parse(rawBody);

    if (
      typeof email !== "string" ||
      typeof reply !== "string" ||
      !email.trim() ||
      !reply.trim() || email.length > 320 || reply.length > 20_000
    ) {
      return NextResponse.json(
        { error: "Missing or invalid fields" },
        { status: 400 }
      );
    }

    const apiKey = process.env.RESEND_API_KEY;
    const fromEmail = process.env.RESEND_FROM_EMAIL;

    if (!apiKey || !fromEmail) {
      console.error("Resend environment variables are missing.");

      return NextResponse.json(
        { error: "Email service is not configured." },
        { status: 503 }
      );
    }

    const resend = new Resend(apiKey);

    const safeReply = escapeHtml(reply.trim()).replace(/\r?\n/g, "<br/>");

    const { data, error } = await resend.emails.send({
      from: fromEmail,
      to: email.trim(),
      subject: "Reply from GAMORA ONLINE",
      html: `
        <div style="font-family:Arial,sans-serif">
          <h2>GAMORA ONLINE</h2>
          <p>${safeReply}</p>
          <br/>
          <hr/>
          <p style="color:#777;font-size:12px">
            Reply from GAMORA ONLINE Customer Support
          </p>
        </div>
      `,
    });

    if (error) {
      console.error("RESEND ERROR:", error);

      return NextResponse.json(
        { error: "Failed to send email." },
        { status: 502 }
      );
    }

    console.log("RESEND SUCCESS:", data);

    return NextResponse.json({
      success: true,
      result: data,
    });
  } catch (error) {
    console.error("RESEND ERROR:", error);

    return NextResponse.json(
      { error: "Server error while sending email." },
      { status: 500 }
    );
  }
}
