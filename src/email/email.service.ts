import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import { generateInvoicePdf } from './invoice-pdf';

export interface SendInvitationEmailParams {
  to: string;
  projectName: string;
  inviterEmail: string;
  role: string;
  inviteLink: string;
}

export interface SendPayoutNotificationEmailParams {
  to: string;
  recipientName?: string;
  amount: string;
  projectName: string;
  date: string;
  payoutLineId: string;
  /** When set, "View in Dashboard" links to /economy?projectId=&payoutLineId= */
  projectId?: string;
}

export interface SendPayoutLinkCreatedEmailParams {
  to: string;
  recipientName?: string;
  amount: string;
  projectName: string;
  projectId: string;
  payoutLineId: string;
  /** Dots claim URL when returned by API */
  dotsClaimUrl?: string | null;
  /** True when freelancer has not completed Dots bank onboarding yet */
  firstPayoutSetup: boolean;
}

export interface SendPayoutLinkUnclaimedReminderEmailParams {
  to: string;
  recipientName?: string;
  amount: string;
  projectName: string;
  payoutLineId: string;
  /** Claim URL from Dots when available */
  dotsLinkUrl?: string;
  /** When set, "Open Kloudboard" links to /economy?projectId=&payoutLineId= */
  projectId?: string;
}

@Injectable()
export class EmailService {
  private resend: Resend | null = null;

  constructor(private config: ConfigService) {
    const apiKey = this.config.get<string>('RESEND_API_KEY');
    if (apiKey) {
      this.resend = new Resend(apiKey);
    }
  }

  async sendInvitationEmail(params: SendInvitationEmailParams): Promise<{
    success: boolean;
    data?: unknown;
    error?: unknown;
  }> {
    const { to, projectName, inviterEmail, role, inviteLink } = params;

    if (!this.resend) {
      console.error(
        '[EmailService] RESEND_API_KEY not set; skipping invitation email',
      );
      return { success: false, error: 'Email not configured' };
    }

    const fromName = this.config.get<string>('RESEND_FROM_NAME') ?? 'kloudboard';
    const fromEmail = this.config.get<string>('RESEND_FROM_EMAIL');
    if (!fromEmail) {
      console.error(
        '[EmailService] RESEND_FROM_EMAIL not set; skipping invitation email',
      );
      return { success: false, error: 'From email not configured' };
    }

    try {
      const { data, error } = await this.resend.emails.send({
        from: `${fromName} <${fromEmail}>`,
        to: [to],
        subject: `You've been invited to join ${projectName}`,
        html: `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="color-scheme" content="light only" />
<meta name="supported-color-schemes" content="light only" />
<style>
  :root { color-scheme: light only; }
  [data-ogsc] .fw, .fw { color: #ffffff !important; }
  u + .body .fw { color: #ffffff !important; }
</style>
</head>
<body class="body" style="margin:0;padding:0;background-color:#ffffff;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;">

<!-- Blue Hero Header -->
<tr>
<td align="center" bgcolor="#3d83f6" style="background-color:#3d83f6;padding:36px 20px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0">
<tr>
<td valign="middle" style="padding-right:10px;">
<img src="https://app.kloudboard.com/logo-inverted.png" alt="k" width="32" height="32" style="display:block;border:0;outline:none;" />
</td>
<td valign="middle">
<span class="fw" style="font-size:22px;font-weight:700;color:#ffffff !important;letter-spacing:-0.3px;text-decoration:none;">kloudboard</span>
</td>
</tr>
</table>
</td>
</tr>

<!-- Body Content -->
<tr>
<td align="center" bgcolor="#ffffff" style="background-color:#ffffff;padding:44px 40px 48px 40px;">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;width:100%;">
<tr>
<td style="font-size:26px;font-weight:700;color:#1a1a1a;padding-bottom:12px;">You're invited to join ${projectName}</td>
</tr>
<tr>
<td style="font-size:16px;line-height:24px;color:#555555;padding-bottom:8px;">${inviterEmail} has invited you to join as a <strong>${role}</strong>.</td>
</tr>
<tr>
<td style="font-size:14px;line-height:22px;color:#999999;padding-bottom:36px;">This invitation will expire in 7 days.</td>
</tr>
<tr>
<td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr>
<td align="center" bgcolor="#3d83f6" style="background-color:#3d83f6;border-radius:12px;">
<!--[if mso]>
<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${inviteLink}" style="height:56px;v-text-anchor:middle;width:100%;" arcsize="21%" fillcolor="#3d83f6" stroke="f">
<w:anchorlock/>
<center style="font-size:18px;font-weight:bold;color:#ffffff;">Accept Invitation &rarr;</center>
</v:roundrect>
<![endif]-->
<!--[if !mso]><!-->
<a href="${inviteLink}" target="_blank" class="fw" style="display:block;padding:18px 0;font-size:18px;font-weight:700;color:#ffffff !important;text-decoration:none;text-align:center;mso-hide:all;">
<!--<![endif]-->
<span class="fw" style="color:#ffffff !important;">Accept Invitation &rarr;</span>
<!--[if !mso]><!-->
</a>
<!--<![endif]-->
</td>
</tr>
</table>
</td>
</tr>
</table>
</td>
</tr>

<!-- Footer -->
<tr>
<td align="center" bgcolor="#ffffff" style="background-color:#ffffff;padding:20px 20px 40px 20px;border-top:1px solid #f0f0f0;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0">
<tr>
<td align="center" style="font-size:13px;color:#999999;">
<a href="https://app.kloudboard.com" style="color:#999999;text-decoration:none;">Website</a>
<span style="padding:0 6px;">&middot;</span>
<a href="https://twitter.com/kloudboard" style="color:#999999;text-decoration:none;">Twitter</a>
<span style="padding:0 6px;">&middot;</span>
<a href="https://discord.gg/XZh4aYH4D7" style="color:#999999;text-decoration:none;">Discord</a>
</td>
</tr>
<tr>
<td align="center" style="font-size:12px;color:#bbbbbb;padding-top:8px;">
&copy; 2026 kloudboard &middot; 124 City Road, London, EC1V 2NX, UK
</td>
</tr>
</table>
</td>
</tr>

</table>
</body>
</html>`,
      });

      if (error) {
        console.error('[EmailService] Error sending invitation email:', error);
        return { success: false, error };
      }

      return { success: true, data };
    } catch (error) {
      console.error('[EmailService] Error in sendInvitationEmail:', error);
      return { success: false, error };
    }
  }

  async sendPayoutNotificationEmail(params: SendPayoutNotificationEmailParams): Promise<{
    success: boolean;
    data?: unknown;
    error?: unknown;
  }> {
    const { to, recipientName, amount, projectName, date, payoutLineId, projectId } = params;

    if (!this.resend) {
      console.error('[EmailService] RESEND_API_KEY not set; skipping payout notification email');
      return { success: false, error: 'Email not configured' };
    }

    const fromName = this.config.get<string>('RESEND_FROM_NAME') ?? 'kloudboard';
    const fromEmail = this.config.get<string>('RESEND_FROM_EMAIL');
    if (!fromEmail) {
      console.error('[EmailService] RESEND_FROM_EMAIL not set; skipping payout notification email');
      return { success: false, error: 'From email not configured' };
    }

    const greeting = recipientName ? `Hi ${recipientName},` : 'Hi,';
    const appUrl = this.config.get<string>('APP_URL') ?? this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:3000';
    const base = appUrl.replace(/\/$/, '');
    const dashboardLink =
      projectId?.trim()
        ? `${base}/economy?${new URLSearchParams({
            projectId: projectId.trim(),
            payoutLineId: payoutLineId.trim(),
          }).toString()}`
        : `${base}/economy`;

    const allowWithoutInvoice =
      this.config.get<string>('PAYOUT_EMAIL_ALLOW_WITHOUT_INVOICE')?.trim() === '1';

    let pdfBuffer: Buffer | null = null;
    const lastPdfErr: unknown[] = [];
    for (let attempt = 0; attempt < 3 && !pdfBuffer; attempt++) {
      try {
        pdfBuffer = await generateInvoicePdf({
          recipientName: recipientName ?? 'Recipient',
          amount,
          projectName,
          date,
          referenceId: payoutLineId.slice(0, 8).toUpperCase(),
        });
      } catch (pdfErr) {
        lastPdfErr.push(pdfErr);
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
        }
      }
    }

    if (!pdfBuffer && !allowWithoutInvoice) {
      console.error(
        '[EmailService] Invoice PDF required but generation failed after retries',
        lastPdfErr[lastPdfErr.length - 1],
      );
      return { success: false, error: 'invoice_pdf_failed' };
    }

    if (!pdfBuffer && allowWithoutInvoice) {
      console.warn('[EmailService] PAYOUT_EMAIL_ALLOW_WITHOUT_INVOICE=1: sending payout email without PDF');
    }

    const attachments: { filename: string; content: Buffer }[] = [];
    if (pdfBuffer) {
      attachments.push({
        filename: `invoice-${payoutLineId.slice(0, 8)}.pdf`,
        content: pdfBuffer,
      });
    }

    try {
      const { data, error } = await this.resend.emails.send({
        from: `${fromName} <${fromEmail}>`,
        to: [to],
        subject: `You received a payment of ${amount}`,
        attachments,
        html: `
        <!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
        <html style="height:100%" dir="ltr" lang="en">
          <head>
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
          </head>
          <body style="font-family:ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,'Noto Sans',sans-serif;margin:0;background-color:#f9fafb;padding:2rem 0">
            <table align="center" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="max-width:480px;margin:0 auto">
              <tbody><tr><td style="padding:0 1rem">
                <table width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
                  <tbody>
                    <tr>
                      <td style="padding:32px 32px 24px;text-align:center">
                        <div style="width:48px;height:48px;border-radius:50%;background-color:#dcfce7;margin:0 auto 16px;line-height:48px;font-size:20px">&#x2714;</div>
                        <h1 style="font-size:20px;font-weight:600;color:#111827;margin:0 0 8px">Payment Received</h1>
                        <p style="font-size:14px;color:#6b7280;margin:0">${date}</p>
                      </td>
                    </tr>
                    <tr>
                      <td style="padding:0 32px 24px">
                        <p style="font-size:14px;color:#374151;margin:0 0 16px">${greeting}</p>
                        <p style="font-size:14px;color:#374151;margin:0 0 24px">A payment has been sent to your default payout method. The funds should arrive according to your payment provider's processing times.${pdfBuffer ? ' An invoice is attached to this email for your records.' : allowWithoutInvoice ? ' (Invoice PDF could not be generated; contact support if you need a copy.)' : ''}</p>
                        <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color:#f9fafb;border-radius:8px;border:1px solid #e5e7eb">
                          <tbody>
                            <tr>
                              <td style="padding:16px 20px;border-bottom:1px solid #e5e7eb">
                                <table width="100%" border="0" cellpadding="0" cellspacing="0">
                                  <tr>
                                    <td style="font-size:13px;color:#6b7280">Amount</td>
                                    <td style="font-size:16px;font-weight:600;color:#111827;text-align:right">${amount}</td>
                                  </tr>
                                </table>
                              </td>
                            </tr>
                            <tr>
                              <td style="padding:12px 20px;border-bottom:1px solid #e5e7eb">
                                <table width="100%" border="0" cellpadding="0" cellspacing="0">
                                  <tr>
                                    <td style="font-size:13px;color:#6b7280">From</td>
                                    <td style="font-size:13px;color:#111827;text-align:right">${projectName}</td>
                                  </tr>
                                </table>
                              </td>
                            </tr>
                            <tr>
                              <td style="padding:12px 20px">
                                <table width="100%" border="0" cellpadding="0" cellspacing="0">
                                  <tr>
                                    <td style="font-size:13px;color:#6b7280">Reference</td>
                                    <td style="font-size:11px;color:#9ca3af;text-align:right;font-family:monospace">${payoutLineId.slice(0, 8)}</td>
                                  </tr>
                                </table>
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </td>
                    </tr>
                    <tr>
                      <td style="padding:0 32px 32px;text-align:center">
                        <a href="${dashboardLink}" style="display:inline-block;padding:10px 24px;background-color:#111827;color:#ffffff;font-size:14px;font-weight:500;text-decoration:none;border-radius:8px">View in Dashboard</a>
                      </td>
                    </tr>
                  </tbody>
                </table>
                <p style="text-align:center;font-size:12px;color:#9ca3af;margin:16px 0 0">Sent by ${fromName}</p>
              </td></tr></tbody>
            </table>
          </body>
        </html>
      `,
      });

      if (error) {
        console.error('[EmailService] Error sending payout notification email:', error);
        return { success: false, error };
      }

      return { success: true, data };
    } catch (error) {
      console.error('[EmailService] Error in sendPayoutNotificationEmail:', error);
      return { success: false, error };
    }
  }

  /**
   * Kloudboard notice when a Dots payout link is issued (link_sent). The payment partner may also email the recipient.
   */
  async sendPayoutLinkCreatedEmail(
    params: SendPayoutLinkCreatedEmailParams,
  ): Promise<{ success: boolean; data?: unknown; error?: unknown }> {
    const {
      to,
      recipientName,
      amount,
      projectName,
      projectId,
      payoutLineId,
      dotsClaimUrl,
      firstPayoutSetup,
    } = params;

    if (!this.resend) {
      console.error('[EmailService] RESEND_API_KEY not set; skipping payout link created email');
      return { success: false, error: 'Email not configured' };
    }

    const fromName = this.config.get<string>('RESEND_FROM_NAME') ?? 'kloudboard';
    const fromEmail = this.config.get<string>('RESEND_FROM_EMAIL');
    if (!fromEmail) {
      console.error('[EmailService] RESEND_FROM_EMAIL not set; skipping payout link created email');
      return { success: false, error: 'From email not configured' };
    }

    const greeting = recipientName ? `Hi ${recipientName},` : 'Hi,';
    const appUrl = this.config.get<string>('APP_URL') ?? this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:3000';
    const base = appUrl.replace(/\/$/, '');
    const dashboardLink = `${base}/economy?${new URLSearchParams({
      projectId: projectId.trim(),
      payoutLineId: payoutLineId.trim(),
    }).toString()}`;

    const subject = firstPayoutSetup
      ? `Complete payout setup to receive ${amount} from ${projectName}`
      : `Payment link ready: ${amount} from ${projectName}`;

    const mainCopy = firstPayoutSetup
      ? `A payment of <strong>${amount}</strong> from <strong>${projectName}</strong> is ready. Complete your payout setup using the link below so we can send your funds.`
      : `A payment of <strong>${amount}</strong> from <strong>${projectName}</strong> is ready to claim.`;

    const claimBlock = dotsClaimUrl?.trim()
      ? `<div style="text-align:center;margin:24px 0"><a href="${dotsClaimUrl.trim()}" style="display:inline-block;padding:10px 24px;background-color:#111827;color:#ffffff;font-size:14px;font-weight:500;text-decoration:none;border-radius:8px">${firstPayoutSetup ? 'Set up payout' : 'Claim payment'}</a></div>`
      : `<p style="font-size:14px;color:#6b7280;margin:16px 0 0">Check your inbox for a message from our payment partner with your claim link, or open Kloudboard below.</p>`;

    try {
      const { data, error } = await this.resend.emails.send({
        from: `${fromName} <${fromEmail}>`,
        to: [to],
        subject,
        html: `
        <!DOCTYPE html>
        <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body style="font-family:ui-sans-serif,system-ui,sans-serif;margin:0;background-color:#f9fafb;padding:2rem 0">
          <table align="center" width="100%" style="max-width:480px;margin:0 auto">
            <tr><td style="padding:0 1rem">
              <table width="100%" style="background-color:#fff;border-radius:12px;border:1px solid #e5e7eb">
                <tr><td style="padding:28px 28px 8px;text-align:center">
                  <h1 style="font-size:18px;font-weight:600;color:#111827;margin:0">${firstPayoutSetup ? 'Payout setup required' : 'Payment link ready'}</h1>
                </td></tr>
                <tr><td style="padding:0 28px 20px">
                  <p style="font-size:14px;color:#374151;margin:0 0 12px">${greeting}</p>
                  <p style="font-size:14px;color:#374151;margin:0 0 8px">${mainCopy}</p>
                  ${claimBlock}
                  <p style="font-size:13px;color:#6b7280;margin:16px 0 0">Reference: ${payoutLineId.slice(0, 8)}</p>
                  <div style="text-align:center;margin:20px 0 0">
                    <a href="${dashboardLink}" style="font-size:13px;color:#2563eb">Open in Kloudboard</a>
                  </div>
                </td></tr>
              </table>
              <p style="text-align:center;font-size:12px;color:#9ca3af;margin:16px 0 0">Sent by ${fromName}</p>
            </td></tr>
          </table>
        </body></html>`,
      });

      if (error) {
        console.error('[EmailService] Error sending payout link created email:', error);
        return { success: false, error };
      }
      return { success: true, data };
    } catch (error) {
      console.error('[EmailService] Error in sendPayoutLinkCreatedEmail:', error);
      return { success: false, error };
    }
  }

  /**
   * Kloudboard follow-up when a Dots payout link has not been claimed after the configured delay.
   */
  async sendPayoutLinkUnclaimedReminderEmail(
    params: SendPayoutLinkUnclaimedReminderEmailParams,
  ): Promise<{ success: boolean; data?: unknown; error?: unknown }> {
    const { to, recipientName, amount, projectName, payoutLineId, dotsLinkUrl, projectId } = params;

    if (!this.resend) {
      console.error('[EmailService] RESEND_API_KEY not set; skipping unclaimed payout link reminder');
      return { success: false, error: 'Email not configured' };
    }

    const fromName = this.config.get<string>('RESEND_FROM_NAME') ?? 'kloudboard';
    const fromEmail = this.config.get<string>('RESEND_FROM_EMAIL');
    if (!fromEmail) {
      console.error('[EmailService] RESEND_FROM_EMAIL not set; skipping unclaimed payout link reminder');
      return { success: false, error: 'From email not configured' };
    }

    const greeting = recipientName ? `Hi ${recipientName},` : 'Hi,';
    const appUrl = this.config.get<string>('APP_URL') ?? this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:3000';
    const base = appUrl.replace(/\/$/, '');
    const dashboardLink =
      projectId?.trim()
        ? `${base}/economy?${new URLSearchParams({
            projectId: projectId.trim(),
            payoutLineId: payoutLineId.trim(),
          }).toString()}`
        : `${base}/economy`;
    const cta = dotsLinkUrl
      ? `<a href="${dotsLinkUrl}" style="display:inline-block;padding:10px 24px;background-color:#111827;color:#ffffff;font-size:14px;font-weight:500;text-decoration:none;border-radius:8px">Claim your payment</a>`
      : `<p style="font-size:14px;color:#6b7280;margin:0">Use the link in the original email from our payment partner to claim this payment.</p>`;

    try {
      const { data, error } = await this.resend.emails.send({
        from: `${fromName} <${fromEmail}>`,
        to: [to],
        subject: `Reminder: claim your ${amount} payment from ${projectName}`,
        html: `
        <!DOCTYPE html>
        <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
        <body style="font-family:ui-sans-serif,system-ui,sans-serif;margin:0;background-color:#f9fafb;padding:2rem 0">
          <table align="center" width="100%" style="max-width:480px;margin:0 auto">
            <tr><td style="padding:0 1rem">
              <table width="100%" style="background-color:#fff;border-radius:12px;border:1px solid #e5e7eb">
                <tr><td style="padding:28px 28px 8px;text-align:center">
                  <h1 style="font-size:18px;font-weight:600;color:#111827;margin:0">Payment still waiting</h1>
                </td></tr>
                <tr><td style="padding:0 28px 20px">
                  <p style="font-size:14px;color:#374151;margin:0 0 12px">${greeting}</p>
                  <p style="font-size:14px;color:#374151;margin:0 0 16px">You have a pending payment of <strong>${amount}</strong> from <strong>${projectName}</strong>. Please claim it so we can send the funds to your payout method.</p>
                  <div style="text-align:center;margin:20px 0">${cta}</div>
                  <p style="font-size:13px;color:#6b7280;margin:16px 0 0">Reference: ${payoutLineId.slice(0, 8)}</p>
                </td></tr>
                <tr><td style="padding:0 28px 28px;text-align:center">
                  <a href="${dashboardLink}" style="font-size:13px;color:#2563eb">Open Kloudboard</a>
                </td></tr>
              </table>
              <p style="text-align:center;font-size:12px;color:#9ca3af;margin:16px 0 0">Sent by ${fromName}</p>
            </td></tr>
          </table>
        </body></html>`,
      });

      if (error) {
        console.error('[EmailService] Error sending unclaimed payout link reminder:', error);
        return { success: false, error };
      }
      return { success: true, data };
    } catch (error) {
      console.error('[EmailService] Error in sendPayoutLinkUnclaimedReminderEmail:', error);
      return { success: false, error };
    }
  }
}
