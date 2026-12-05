import nodemailer, { type Transporter } from "nodemailer";

/**
 * Sends one-time verification codes over SMTP. Configure on the server only:
 * SMTP_HOST, SMTP_PORT (465 or 587), SMTP_USER, SMTP_PASS, MAIL_FROM.
 * Works with Gmail (app password), Brevo, Resend SMTP, Mailgun, etc.
 */
let transporter: Transporter | null = null;

export function emailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim());
}

function getTransporter(): Transporter {
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 465);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }
  return transporter;
}

export type CodePurpose = "signup" | "reset";

export async function sendVerificationCode(to: string, code: string, purpose: CodePurpose, locale: "ar" | "en"): Promise<void> {
  const from = process.env.MAIL_FROM?.trim() || `NEO RELAY <${process.env.SMTP_USER}>`;
  const ar = locale === "ar";
  const subject = purpose === "signup"
    ? (ar ? "رمز إنشاء حساب NEO RELAY" : "Your NEO RELAY sign-up code")
    : (ar ? "رمز إعادة تعيين كلمة مرور NEO RELAY" : "Your NEO RELAY password reset code");
  const intro = purpose === "signup"
    ? (ar ? "استخدم هذا الرمز لإكمال إنشاء حسابك:" : "Use this code to finish creating your account:")
    : (ar ? "استخدم هذا الرمز لتعيين كلمة مرور جديدة:" : "Use this code to set a new password:");
  const outro = ar
    ? "صالح لمدة 10 دقائق. إذا لم تطلب هذا الرمز فتجاهل الرسالة."
    : "Valid for 10 minutes. If you didn't request it, ignore this email.";
  const dir = ar ? "rtl" : "ltr";
  await getTransporter().sendMail({
    from,
    to,
    subject,
    text: `${intro}\n\n${code}\n\n${outro}`,
    html: `<div dir="${dir}" style="font-family:system-ui,sans-serif;max-width:440px;margin:auto;padding:24px;color:#1c2a20"><h2 style="margin:0 0 12px">NEO RELAY</h2><p>${intro}</p><p style="font-size:30px;letter-spacing:8px;font-weight:700;background:#f1f6ee;border-radius:10px;padding:14px;text-align:center" dir="ltr">${code}</p><p style="color:#6b776e;font-size:13px">${outro}</p></div>`,
  });
}
