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
        html: `
        <!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
        <html style="height:100%" dir="ltr" lang="en">
          <head>
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
          </head>
          <body style="font-family:ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,'Noto Sans',sans-serif;margin:0;display:flex;height:100%;justify-content:center;background-color:#ffffff;padding-top:2rem">
            <table align="center" width="100%" border="0" cellPadding="0" cellSpacing="0" role="presentation" style="max-width:37.5em;margin:0 auto;height:100%">
              <tbody><tr><td>
                <table align="center" width="100%" border="0" cellPadding="0" cellSpacing="0" role="presentation" style="display:flex;height:100%;justify-content:center;background-color:#ffffff;padding:2rem 1.5rem;font-size:1rem;line-height:1.5rem">
                  <tbody><tr><td>
                    <div style="width:100%;text-align:center">
                      <h1 style="font-size:1.5rem;line-height:2rem;margin-bottom:1rem">You've been invited to join ${projectName}</h1>
                      <p style="font-size:14px;line-height:24px;margin:16px 0">${inviterEmail} has invited you to join as a <strong>${role}</strong>.</p>
                      <p style="font-size:14px;line-height:24px;margin:16px 0;color:#666">This invitation will expire in 7 days.</p>
                    </div>
                    <div style="width:100%;text-align:center;margin-top:2rem">
                      <a href="${inviteLink}" style="color:#000000;text-decoration:underline;font-weight:500">Accept invitation</a>
                    </div>
                  </td></tr></tbody>
                </table>
              </td></tr></tbody>
            </table>
          </body>
        </html>
      `,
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
    const { to, recipientName, amount, projectName, date, payoutLineId } = params;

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
    const dashboardLink = `${appUrl.replace(/\/$/, '')}/dashboard/economy`;

    let pdfBuffer: Buffer | null = null;
    try {
      pdfBuffer = await generateInvoicePdf({
        recipientName: recipientName ?? 'Recipient',
        amount,
        projectName,
        date,
        referenceId: payoutLineId.slice(0, 8).toUpperCase(),
      });
    } catch (pdfErr) {
      console.warn('[EmailService] PDF invoice generation failed, sending email without attachment:', pdfErr);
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
                        <p style="font-size:14px;color:#374151;margin:0 0 24px">A payment has been sent to your default payout method. The funds should arrive according to your payment provider's processing times.${pdfBuffer ? ' An invoice is attached to this email for your records.' : ''}</p>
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
}
