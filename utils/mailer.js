import nodemailer from "nodemailer";
import env from "../config/env.js";

const transport =
  env.smtp &&
  nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.port === 465,
    auth: { user: env.smtp.user, pass: env.smtp.pass },
  });

// An object, so the tests can replace "send" and never email anyone.
export const mailer = {
  send: async ({ to, subject, text, html }) => {
    if (transport) {
      await transport.sendMail({ from: env.smtp.from, to, subject, text, html });
      return;
    }
    if (process.env.NODE_ENV === "production") {
      throw new Error("Email is not configured. See SMTP_* in .env.example.");
    }
    console.warn(
      `\nSMTP is not configured, so this email was NOT sent.\nTo: ${to}\n${text}\n`
    );
  },
};

export const sendVerificationCode = (to, code, minutes) =>
  mailer.send({
    to,
    subject: `${code} is your Socialgram code`,
    text: `Your Socialgram verification code is ${code}. It expires in ${minutes} minutes. If you did not ask for it, ignore this email.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:420px;margin:auto;padding:24px;text-align:center">
        <h2 style="margin:0 0 16px">Confirm your email</h2>
        <p>Enter this code to continue signing up for Socialgram:</p>
        <p style="font-size:32px;font-weight:bold;letter-spacing:8px;margin:24px 0">${code}</p>
        <p style="color:#6b6b6b;font-size:13px">It expires in ${minutes} minutes. If you did not ask for it, ignore this email.</p>
      </div>`,
  });
