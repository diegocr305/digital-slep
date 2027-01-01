/**
 * Envío de correo por SMTP autenticado, sin dependencias externas (solo node:net y node:tls).
 * Puerto 465: TLS desde el inicio. Otro puerto (587): conexión normal y STARTTLS obligatorio. Siempre verifica el certificado.
 * Pensado para la casilla institucional de Google Workspace con clave de aplicación.
 */
import * as net from 'node:net';
import * as tls from 'node:tls';

/** secure: TLS desde el inicio (por defecto, solo en el puerto 465). rejectUnauthorized: solo se apaga en pruebas. */
export interface MailConfig { host: string; port: number; user: string; pass: string; from: string; secure?: boolean; rejectUnauthorized?: boolean }
export interface Mail { to: string; subject: string; text: string; html?: string }

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const wrap = (s: string) => s.replace(/.{1,76}/g, '$&\r\n');
/** Encabezado con caracteres no ASCII (RFC 2047). */
const header = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
/** Quita saltos de línea de lo que va en encabezados (evita inyección de cabeceras). */
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
const address = (s: string) => /<([^<>\s]+@[^<>\s]+)>/.exec(s)?.[1] ?? s.trim();

export function buildMessage(cfg: Pick<MailConfig, 'from' | 'host'>, m: Mail, date = new Date()) {
  const boundary = `slep-${date.getTime().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const fromName = /^(.*)<[^>]+>$/.exec(cfg.from)?.[1]?.trim().replace(/^"|"$/g, '');
  const headers = [
    `From: ${fromName ? `${header(oneLine(fromName))} <${address(cfg.from)}>` : address(cfg.from)}`,
    `To: ${oneLine(m.to)}`,
    `Subject: ${header(oneLine(m.subject))}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${boundary}@${cfg.host}>`,
    'MIME-Version: 1.0',
  ];
  const part = (type: string, body: string) => [`Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', wrap(b64(body))].join('\r\n');
  const body = m.html
    ? [`Content-Type: multipart/alternative; boundary="${boundary}"`, '', `--${boundary}`, part('text/plain', m.text), `--${boundary}`, part('text/html', m.html), `--${boundary}--`, ''].join('\r\n')
    : part('text/plain', m.text);
  return `${headers.join('\r\n')}\r\n${body}`;
}

/** Lee respuestas SMTP completas (incluidas las multilínea «250-...»). */
class Reader {
  private buf = '';
  private waiting: ((line: string) => void)[] = [];
  private lines: string[] = [];
  private error: Error | null = null;
  constructor(private sock: net.Socket) { this.attach(sock); }
  attach(sock: net.Socket) {
    this.sock = sock;
    sock.setEncoding('utf8');
    sock.on('data', (d: string) => {
      this.buf += d;
      let i: number;
      while ((i = this.buf.indexOf('\r\n')) >= 0) { this.lines.push(this.buf.slice(0, i)); this.buf = this.buf.slice(i + 2); }
      this.flush();
    });
    sock.on('error', (e) => { this.error = e; this.flush(); });
    sock.on('close', () => { this.error ??= new Error('El servidor de correo cerró la conexión'); this.flush(); });
  }
  private flush() {
    while (this.waiting.length && (this.lines.length || this.error)) {
      const w = this.waiting.shift()!;
      w(this.lines.length ? this.lines.shift()! : `__ERR__${this.error!.message}`);
    }
  }
  private line() { return new Promise<string>((r) => { this.waiting.push(r); this.flush(); }); }
  async reply(expect: number[]) {
    const all: string[] = [];
    for (;;) {
      const l = await this.line();
      if (l.startsWith('__ERR__')) throw new Error(l.slice(7));
      all.push(l);
      if (/^\d{3} /.test(l) || /^\d{3}$/.test(l)) break;
    }
    const code = Number(all[all.length - 1].slice(0, 3));
    if (!expect.includes(code)) throw new Error(`SMTP ${code}: ${all.join(' | ').slice(0, 200)}`);
    return all;
  }
}

export async function sendMail(cfg: MailConfig, m: Mail, timeoutMs = 20_000): Promise<void> {
  if (!/^[^@\s<>]+@[^@\s<>]+$/.test(m.to)) throw new Error('Destinatario inválido');
  const verify = cfg.rejectUnauthorized ?? true;
  const implicit = cfg.secure ?? cfg.port === 465;
  let sock: net.Socket = implicit
    ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host, rejectUnauthorized: verify })
    : net.connect({ host: cfg.host, port: cfg.port });
  sock.setTimeout(timeoutMs, () => sock.destroy(new Error('Tiempo de espera agotado con el servidor de correo')));
  const r = new Reader(sock);
  const send = (cmd: string) => sock.write(`${cmd}\r\n`);
  try {
    await r.reply([220]);
    send('EHLO slep-digital');
    let ehlo = await r.reply([250]);
    if (!implicit) {
      if (!ehlo.some((l) => /STARTTLS/i.test(l))) throw new Error('El servidor no ofrece STARTTLS: no se envía en claro');
      send('STARTTLS');
      await r.reply([220]);
      // Desde aquí todo va cifrado: se deja de escuchar el socket en claro.
      for (const ev of ['data', 'error', 'close']) sock.removeAllListeners(ev);
      sock.setTimeout(0);
      const secure = tls.connect({ socket: sock, servername: cfg.host, rejectUnauthorized: verify });
      await new Promise<void>((ok, ko) => { secure.once('secureConnect', ok); secure.once('error', ko); });
      sock = secure;
      sock.setTimeout(timeoutMs, () => sock.destroy(new Error('Tiempo de espera agotado con el servidor de correo')));
      r.attach(sock);
      send('EHLO slep-digital');
      ehlo = await r.reply([250]);
    }
    send(`AUTH PLAIN ${Buffer.from(`\0${cfg.user}\0${cfg.pass}`, 'utf8').toString('base64')}`);
    await r.reply([235]);
    send(`MAIL FROM:<${address(cfg.from)}>`);
    await r.reply([250]);
    send(`RCPT TO:<${m.to}>`);
    await r.reply([250, 251]);
    send('DATA');
    await r.reply([354]);
    // Puntos al inicio de línea se duplican (RFC 5321, 4.5.2).
    sock.write(`${buildMessage(cfg, m).replace(/\r\n\./g, '\r\n..')}\r\n.\r\n`);
    await r.reply([250]);
    send('QUIT');
    await r.reply([221]).catch(() => undefined);
  } finally {
    sock.destroy();
  }
}

/** Espera aleatoria entre dos correos seguidos, en milisegundos. Con maxMs = 0 no hay espera. */
export interface MailSpacing { minMs: number; maxMs: number }
/**
 * Espacia los envíos de una ráfaga: entre un correo y el siguiente pasan entre minMs y maxMs (al azar). Los envíos se hacen de a uno.
 * Un correo que llega con el servidor en reposo sale de inmediato: la espera solo se aplica si el anterior terminó hace poco.
 * Sirve para no enviar decenas de correos en el mismo segundo y para respetar los límites de la casilla (Google: 2.000 mensajes por día y por casilla).
 */
export class MailGate {
  private tail: Promise<unknown> = Promise.resolve();
  private lastEnd = 0;
  constructor(
    private readonly now: () => number = () => Date.now(),
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    private readonly rand: () => number = Math.random,
  ) {}
  run<T>(spacing: MailSpacing, task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(async () => {
      if (spacing.maxMs > 0) {
        const gap = spacing.minMs + this.rand() * Math.max(0, spacing.maxMs - spacing.minMs);
        const wait = this.lastEnd + gap - this.now();
        if (wait > 0) await this.sleep(wait);
      }
      try { return await task(); } finally { this.lastEnd = this.now(); }
    });
    this.tail = result.catch(() => undefined); // un envío que falla no frena a los demás
    return result;
  }
}
const gates = new Map<string, MailGate>();
/** Una compuerta por casilla: el espaciado protege la cuota de cada casilla, y las sedes con casilla propia no se esperan entre sí. */
const gateOf = (user: string) => { let g = gates.get(user); if (!g) { g = new MailGate(); gates.set(user, g); } return g; };
/** Como sendMail, pero espaciado respecto de los demás envíos espaciados. Para avisos y resúmenes, no para códigos que alguien espera en pantalla. */
export const sendMailSpaced = (cfg: MailConfig, m: Mail, spacing: MailSpacing, timeoutMs?: number) => gateOf(cfg.user).run(spacing, () => sendMail(cfg, m, timeoutMs));