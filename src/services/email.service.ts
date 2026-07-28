import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { OtpPurpose } from '@prisma/client';

let transporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST || 'smtp.zoho.com';
  const port = Number(process.env.SMTP_PORT || 465);
  const secure =
    process.env.SMTP_SECURE === undefined
      ? port === 465
      : process.env.SMTP_SECURE === 'true' || process.env.SMTP_SECURE === '1';
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!user || !pass) {
    throw new Error('SMTP_USER and SMTP_PASS must be configured to send email');
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });

  return transporter;
}

function purposeLabel(purpose: OtpPurpose): string {
  switch (purpose) {
    case OtpPurpose.PIN_RESET:
      return 'PIN reset';
    case OtpPurpose.SIGN_IN:
    case OtpPurpose.SP_SIGNIN:
    case OtpPurpose.CONSUMER_SIGNIN:
      return 'sign-in';
    default:
      return 'verification';
  }
}

export async function sendOtpEmail(
  to: string,
  code: string,
  purpose: OtpPurpose,
): Promise<void> {
  const from =
    process.env.SMTP_FROM ||
    process.env.SMTP_USER ||
    'Hojaega <noreply@hojaega.pk>';
  const label = purposeLabel(purpose);
  const subject = `Your Hojaega ${label} code: ${code}`;
  const text = [
    `Your Hojaega ${label} code is: ${code}`,
    '',
    'This code expires in a few minutes. Do not share it with anyone.',
    '',
    'If you did not request this, you can ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family:Poppins,Arial,sans-serif;max-width:480px;margin:0 auto;color:#1E1B4B">
      <h2 style="margin:0 0 12px;font-size:20px">Hojaega verification</h2>
      <p style="margin:0 0 16px;color:#64748B">Use this ${label} code:</p>
      <p style="margin:0 0 20px;font-size:28px;font-weight:700;letter-spacing:4px">${code}</p>
      <p style="margin:0;color:#64748B;font-size:14px">This code expires shortly. Do not share it with anyone.</p>
    </div>
  `;

  const mailer = getTransporter();
  await mailer.sendMail({ from, to, subject, text, html });
}
