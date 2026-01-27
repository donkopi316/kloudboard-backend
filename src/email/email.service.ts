import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

export interface SendInvitationEmailParams {
  to: string;
  projectName: string;
  inviterEmail: string;
  role: string;
  inviteLink: string;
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
}
