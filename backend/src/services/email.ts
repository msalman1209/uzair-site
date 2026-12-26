import net from "node:net";
import tls from "node:tls";
import { config } from "../config";

/**
 * Minimal SMTP client (node net/tls, no dependency) for the password-reset
 * email: EHLO, STARTTLS when advertised (or implicit TLS when SMTP_SECURE
 * is true / port 465), AUTH LOGIN, MAIL FROM / RCPT TO / DATA.
 *
 * Configured only when SMTP_HOST, SMTP_USER, SMTP_PASS and SMTP_FROM are
 * all set (SMTP_PORT defaults to 587). When not configured, callers must
 * say so honestly — never claim an email was sent.
 */

export function isSmtpConfigured(): boolean {
  return Boolean(config.smtpHost.trim() && config.smtpUser.trim() && config.smtpPass && config.smtpFrom.trim());
}

function useImplicitTls(): boolean {
  const raw = (config.smtpSecure || "").trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(raw)) return true;
  if (["0", "false", "no", "off"].includes(raw)) return false;
  return config.smtpPort === 465;
}

interface SmtpReply {
  code: number;
  lines: string[];
}

class SmtpConnection {
  private socket: net.Socket;
  private buffer = "";
  private waiters: Array<(reply: SmtpReply) => void> = [];
  private pendingLines: string[] = [];

  constructor(socket: net.Socket) {
    this.socket = socket;
    this.attach(socket);
  }

  private attach(socket: net.Socket) {
    this.socket = socket;
    socket.setEncoding("utf8");
    socket.setTimeout(15_000, () => socket.destroy(new Error("SMTP connection timed out")));
    socket.on("data", (chunk: string) => {
      this.buffer += chunk;
      let idx: number;
      while ((idx = this.buffer.indexOf("\r\n")) >= 0) {
        const line = this.buffer.slice(0, idx);
        this.buffer = this.buffer.slice(idx + 2);
        this.pendingLines.push(line);
        // Final line of a reply: "250 text" (continuations are "250-text").
        if (/^\d{3}( |$)/.test(line)) {
          const reply = { code: Number(line.slice(0, 3)), lines: this.pendingLines };
          this.pendingLines = [];
          const waiter = this.waiters.shift();
          if (waiter) waiter(reply);
        }
      }
    });
    socket.on("error", () => {
      const waiter = this.waiters.shift();
      if (waiter) waiter({ code: 0, lines: [] });
    });
  }

  readReply(): Promise<SmtpReply> {
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  async command(line: string, expect: number[], label?: string): Promise<SmtpReply> {
    this.socket.write(line + "\r\n");
    const reply = await this.readReply();
    if (!expect.includes(reply.code)) {
      // Never include credentials/tokens in errors — a fixed label only
      // (AUTH LOGIN sends base64 credentials as bare lines).
      throw new Error(`SMTP ${label || line.split(" ")[0]} failed with code ${reply.code || "connection error"}`);
    }
    return reply;
  }

  async upgradeToTls(host: string): Promise<void> {
    const plain = this.socket;
    plain.removeAllListeners("data");
    plain.removeAllListeners("error");
    const secure = tls.connect({ socket: plain, servername: host });
    await new Promise<void>((resolve, reject) => {
      secure.once("secureConnect", resolve);
      secure.once("error", reject);
    });
    this.buffer = "";
    this.pendingLines = [];
    this.attach(secure);
  }

  close() {
    try {
      this.socket.end();
    } catch {
      /* already closed */
    }
  }
}

function connectSocket(host: string, port: number, implicitTls: boolean): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = implicitTls
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port });
    const onError = (e: Error) => reject(e);
    socket.once("error", onError);
    socket.once(implicitTls ? "secureConnect" : "connect", () => {
      socket.removeListener("error", onError);
      resolve(socket);
    });
  });
}

export async function sendEmail(input: { to: string; subject: string; text: string }): Promise<void> {
  if (!isSmtpConfigured()) throw new Error("SMTP is not configured");
  const host = config.smtpHost.trim();
  const implicit = useImplicitTls();
  const socket = await connectSocket(host, config.smtpPort, implicit);
  const conn = new SmtpConnection(socket);
  try {
    const greeting = await conn.readReply();
    if (greeting.code !== 220) throw new Error(`SMTP greeting failed with code ${greeting.code}`);
    let ehlo = await conn.command("EHLO nextpva", [250]);
    const advertisesStartTls = ehlo.lines.some((l) => /STARTTLS/i.test(l));
    if (!implicit && advertisesStartTls) {
      await conn.command("STARTTLS", [220]);
      await conn.upgradeToTls(host);
      ehlo = await conn.command("EHLO nextpva", [250]);
    }
    await conn.command("AUTH LOGIN", [334]);
    await conn.command(Buffer.from(config.smtpUser).toString("base64"), [334], "AUTH LOGIN username");
    await conn.command(Buffer.from(config.smtpPass).toString("base64"), [235], "AUTH LOGIN password");
    const from = config.smtpFrom.trim();
    const fromAddress = from.includes("<") ? from.slice(from.indexOf("<") + 1, from.indexOf(">")) : from;
    await conn.command(`MAIL FROM:<${fromAddress}>`, [250]);
    await conn.command(`RCPT TO:<${input.to}>`, [250, 251]);
    await conn.command("DATA", [354]);
    const headers = [
      `From: ${from}`,
      `To: ${input.to}`,
      `Subject: ${input.subject}`,
      `Date: ${new Date().toUTCString()}`,
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="utf-8"',
      "",
    ];
    // Dot-stuff lines starting with "." so the body cannot end DATA early.
    const body = input.text.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
    await conn.command([...headers, body, "."].join("\r\n"), [250], "DATA body");
    await conn.command("QUIT", [221]).catch(() => undefined);
  } finally {
    conn.close();
  }
}

export async function sendPasswordResetEmail(to: string, resetUrl: string): Promise<void> {
  await sendEmail({
    to,
    subject: "Reset your NEXTPVA password",
    text: [
      "We received a request to reset your NEXTPVA password.",
      "",
      `Reset it here (link valid for 1 hour, single use): ${resetUrl}`,
      "",
      "If you did not request this, you can ignore this email — your password stays unchanged.",
    ].join("\n"),
  });
}
