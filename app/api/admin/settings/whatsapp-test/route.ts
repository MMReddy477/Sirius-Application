import { NextResponse } from "next/server";
import { getAdminSettingsContext, privateHeaders } from "@/src/lib/admin/settings-server";

function whatsappAddress(value: string) {
  const phone = value.startsWith("whatsapp:") ? value.slice("whatsapp:".length) : value;
  if (!/^\+[1-9]\d{6,14}$/.test(phone)) return null;
  return `whatsapp:${phone}`;
}

export async function POST() {
  try {
    const result = await getAdminSettingsContext();
    if ("response" in result) return result.response;

    const accountSid = process.env.TWILIO_ACCOUNT_SID ?? "";
    const authToken = process.env.TWILIO_AUTH_TOKEN ?? "";
    const from = whatsappAddress(process.env.TWILIO_WHATSAPP_FROM ?? "");
    const to = whatsappAddress(process.env.TWILIO_WHATSAPP_TEST_TO ?? "");
    const contentSid = process.env.TWILIO_WHATSAPP_TEST_CONTENT_SID ?? "";
    if (
      !/^AC[a-f\d]{32}$/i.test(accountSid)
      || !authToken
      || !from
      || !to
      || !/^HX[a-f\d]{32}$/i.test(contentSid)
    ) {
      return NextResponse.json(
        { error: { code: "whatsapp_not_configured", message: "Configure the Twilio WhatsApp sender, approved test template, credentials, and test recipient in the server environment." } },
        { status: 503, headers: privateHeaders },
      );
    }

    const body = new URLSearchParams({
      From: from,
      To: to,
      ContentSid: contentSid,
    });
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      },
    );
    const payload: unknown = await response.json();
    if (!response.ok) {
      const errorCode = payload && typeof payload === "object" && "code" in payload
        ? payload.code
        : undefined;
      console.error("Twilio WhatsApp test message failed.", {
        status: response.status,
        code: typeof errorCode === "number" ? errorCode : undefined,
      });
      return NextResponse.json(
        { error: { code: "whatsapp_test_failed", message: "Twilio could not send the test message. Verify the approved template, sender, and recipient opt-in." } },
        { status: 502, headers: privateHeaders },
      );
    }

    const status = payload && typeof payload === "object" && "status" in payload && typeof payload.status === "string"
      ? payload.status
      : "accepted";
    return NextResponse.json({ sent: true, status }, { headers: privateHeaders });
  } catch (error) {
    console.error("Twilio WhatsApp test request failed.", error);
    return NextResponse.json(
      { error: { code: "whatsapp_test_failed", message: "The WhatsApp test message could not be sent." } },
      { status: 500, headers: privateHeaders },
    );
  }
}
