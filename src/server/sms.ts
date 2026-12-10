export interface SmsDispatchResult {
  sent: boolean;
  skipped?: boolean;
  provider: 'twilio';
  reason?: string;
  sid?: string;
}

export function normalizePhoneNumber(raw: string): string {
  return raw.trim().replace(/[^\d+\-\s()]/g, '').slice(0, 32);
}

export function countPhoneDigits(raw: string): number {
  return raw.replace(/\D/g, '').length;
}

export function maskPhoneNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 4) return 'registered phone';
  return `***${digits.slice(-4)}`;
}

export function formatPhoneForTwilio(raw: string): string {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return `+${digits}`;
}

export function isTwilioConfigured(): boolean {
  const sid = process.env['TWILIO_ACCOUNT_SID']?.trim();
  const token = process.env['TWILIO_AUTH_TOKEN']?.trim();
  const from = (process.env['TWILIO_FROM_NUMBER'] || process.env['TWILIO_PHONE_NUMBER'])?.trim();
  return Boolean(sid && token && from);
}

export async function sendSmsMatchNotification(params: {
  phoneNumber: string;
  recipientName: string;
  caseNumber: string;
  compatibilityScore?: number;
  lostTitle: string;
  foundTitle: string;
}): Promise<SmsDispatchResult> {
  if (countPhoneDigits(params.phoneNumber) < 7) {
    const reason = 'Lost-item reporter has no valid registered phone number.';
    return { sent: false, skipped: true, provider: 'twilio', reason };
  }

  const twilioSid = process.env['TWILIO_ACCOUNT_SID']?.trim();
  const twilioToken = process.env['TWILIO_AUTH_TOKEN']?.trim();
  const twilioFrom = (
    process.env['TWILIO_FROM_NUMBER'] || process.env['TWILIO_PHONE_NUMBER']
  )?.trim();

  if (!twilioSid || !twilioToken || !twilioFrom) {
    const reason = 'Twilio SMS not configured yet (optional).';
    console.info(`[Twilio SMS] Skipped (${params.caseNumber}): ${reason}`);
    return { sent: false, skipped: true, provider: 'twilio', reason };
  }

  const to = formatPhoneForTwilio(params.phoneNumber);
  const scoreText =
    typeof params.compatibilityScore === 'number'
      ? ` (${params.compatibilityScore}% match)`
      : '';
  const body = `FindIt AI Alert: Hi ${params.recipientName}, your lost item "${params.lostTitle}" matched found item "${params.foundTitle}"${scoreText}. View Case ${params.caseNumber} in FindIt AI to verify ownership.`;

  try {
    const form = new URLSearchParams({
      To: to,
      From: twilioFrom,
      Body: body,
    });
    const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal: AbortSignal.timeout(6000),
      },
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const reason = `Twilio HTTP ${res.status}: ${errBody.slice(0, 200)}`;
      console.error(`[Twilio SMS] Delivery failed (${params.caseNumber} -> ${maskPhoneNumber(to)}): ${reason}`);
      return { sent: false, provider: 'twilio', reason };
    }

    const json = (await res.json().catch(() => ({}))) as { sid?: string };
    return { sent: true, provider: 'twilio', sid: json.sid };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Twilio SMS request failed.';
    console.error(`[Twilio SMS] Exception (${params.caseNumber} -> ${maskPhoneNumber(to)}):`, err);
    return { sent: false, provider: 'twilio', reason };
  }
}
