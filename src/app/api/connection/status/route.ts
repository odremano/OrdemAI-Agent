import { getPhoneNumberInfo } from "@/lib/meta/client";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const required = [
    "META_ACCESS_TOKEN",
    "META_PHONE_NUMBER_ID",
    "META_WABA_ID",
    "META_APP_SECRET",
    "META_VERIFY_TOKEN",
    "OPENROUTER_API_KEY",
  ] as const;

  const missing = required.filter((key) => !process.env[key]);

  if (missing.length > 0) {
    return NextResponse.json(
      {
        status: "missing_config",
        missing,
        verify_token: process.env.META_VERIFY_TOKEN ?? null,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const info = await getPhoneNumberInfo();
    return NextResponse.json(
      {
        status: "connected",
        phone: info.display_phone_number,
        verified_name: info.verified_name,
        quality: info.quality_rating,
        verify_token: process.env.META_VERIFY_TOKEN ?? null,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return NextResponse.json(
      {
        status: "error",
        message: String(error instanceof Error ? error.message : error),
        verify_token: process.env.META_VERIFY_TOKEN ?? null,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
}
