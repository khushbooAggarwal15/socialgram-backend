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

const TEXTS = {
  signup: {
    title: "Confirm your email",
    intro: "Enter this code to continue signing up for Socialgram:",
    warning: "If you did not ask for it, ignore this email.",
  },
  reset: {
    title: "Reset your password",
    intro: "Enter this code to choose a new Socialgram password:",
    warning:
      "If you did not ask for it, ignore this email and do not share the code. Your password stays the same.",
  },
};

const NOTICES = {
  signup: {
    subject: "You already have a Socialgram account",
    text: "Somebody, hopefully you, tried to sign up for Socialgram with this email. It already has an account, so you can simply log in. If you forgot your password, choose \"Forgot password?\" there.",
  },
  reset: {
    subject: "No Socialgram account for this email",
    text: "Somebody, hopefully you, asked to reset a Socialgram password for this email, but it has no account. You may have signed up with another email. If it was not you, ignore this email.",
  },
};

/** Sent in place of a code to somebody who has no use for one. */
export const sendAccountNotice = (to, purpose) => {
  const { subject, text } = NOTICES[purpose];
  return mailer.send({ to, subject, text, html: `<p>${text}</p>` });
};

export const sendVerificationCode = (to, code, minutes, purpose) => {
  const { title, intro, warning } = TEXTS[purpose];
  return mailer.send({
    to,
    subject: `${code} is your Socialgram code`,
    text: `${title}\n\n${intro} ${code}\n\nIt expires in ${minutes} minutes. ${warning}`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:420px;margin:auto;padding:24px;text-align:center">
        <h2 style="margin:0 0 16px">${title}</h2>
        <p>${intro}</p>
        <p style="font-size:32px;font-weight:bold;letter-spacing:8px;margin:24px 0">${code}</p>
        <p style="color:#6b6b6b;font-size:13px">It expires in ${minutes} minutes. ${warning}</p>
      </div>`,
  });
};
