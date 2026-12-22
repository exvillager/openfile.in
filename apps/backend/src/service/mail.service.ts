import { Resend } from "resend";
import { CONFIG } from "../config";
import { transporter, hostEmail } from "../config/mail.config";
import { IMailer, MailPayload } from "../interface/mailer.interface";
import { logger } from "../utils/logger";

export class NodemailerService implements IMailer {
  private transporter;
  private hostEmail;
  private static instance: NodemailerService;

  private constructor() {
    this.transporter = transporter;
    this.hostEmail = hostEmail;
  }

  public static getInstance() {
    if (!this.instance) {
      this.instance = new NodemailerService();
    }
    return this.instance;
  }

  async sendMail({ to, subject, html }: MailPayload): Promise<boolean> {
    try {
      const result = await this.transporter.sendMail({
        from: this.hostEmail,
        to,
        subject,
        html,
      });
      if (!result) throw new Error("Failed to send email");
      logger.info({ provider: "nodemailer" }, "Email sent successfully");
      return true;
    } catch (err) {
      logger.error({ err, provider: "nodemailer" }, "Failed to send email");
      return false;
    }
  }
}

export class ResendMailService implements IMailer {
  private resend: Resend;
  constructor() {
    this.resend = new Resend(CONFIG.RESEND_API_KEY);
  }

  async sendMail({ to, subject, html, text }: MailPayload): Promise<boolean> {
    if (!CONFIG.MAIL_USER) {
      logger.error({ provider: "resend" }, "Resend send error: MAIL_USER is not configured");
      return false;
    }

    const content = html ? { html } : text ? { text } : null;
    if (!content) {
      logger.error({ provider: "resend" }, "Resend send error: missing html or text content");
      return false;
    }

    try {
      await this.resend.emails.send({
        from: CONFIG.MAIL_USER,
        to,
        subject,
        ...content,
      });
      logger.info({ provider: "resend" }, "Resend email sent successfully");
      return true;
    } catch (error) {
      logger.error({ err: error, provider: "resend" }, "Resend send error");
      return false;
    }
  }
}
