import { readFileSync } from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import * as tls from 'node:tls';
import { MailGate, buildMessage, sendMail } from './mailer';

// Certificado autofirmado solo para estas pruebas (servidor falso en localhost).
const FIX = path.join(__dirname, '..', '..', 'test', 'fixtures');
const cert = readFileSync(path.join(FIX, 'smtp-solo-pruebas.crt'));
const key = readFileSync(path.join(FIX, 'smtp-solo-pruebas.key'));

interface Captured { lines: string[]; data: string }
/** Servidor SMTP mínimo: implicitTls = puerto 465; si no, ofrece (o no) STARTTLS. */
function fakeServer(opts: { implicitTls: boolean; offerStartTls?: boolean; authOk?: boolean }) {
  const cap: Captured = { lines: [], data: '' };
  const handle = (sock: net.Socket, secured: boolean) => {
    let buf = '';
    let inData = false;
    const say = (s: string) => sock.write(`${s}\r\n`);
    sock.setEncoding('utf8');
    sock.on('data', (d: string) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (inData) {
          if (line === '.') { inData = false; say('250 OK queued'); } else cap.data += `${line}\r\n`;
          continue;
        }
        cap.lines.push(line);
        if (line.startsWith('EHLO')) { say('250-localhost'); say(`250 ${!secured && opts.offerStartTls ? 'STARTTLS' : 'AUTH PLAIN'}`); }
        else if (line === 'STARTTLS') {
          say('220 Go ahead');
          sock.removeAllListeners('data');
          const s = new tls.TLSSocket(sock, { isServer: true, cert, key });
          handle(s, true);
        } else if (line.startsWith('AUTH PLAIN')) say(opts.authOk === false ? '535 Bad credentials' : '235 OK');
        else if (line.startsWith('MAIL FROM')) say('250 OK');
        else if (line.startsWith('RCPT TO')) say('250 OK');
        else if (line === 'DATA') { inData = true; say('354 Go'); }
        else if (line === 'QUIT') { say('221 Bye'); sock.end(); }
      }
    });
  };
  const server = opts.implicitTls
    ? tls.createServer({ cert, key }, (s) => { s.write('220 localhost ESMTP\r\n'); handle(s, true); })
    : net.createServer((s) => { s.write('220 localhost ESMTP\r\n'); handle(s, false); });
  return new Promise<{ port: number; cap: Captured; close: () => void }>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as net.AddressInfo).port, cap, close: () => server.close() }));
  });
}
const cfg = (port: number) => ({ host: 'localhost', port, user: 'avisos@slepvalparaiso.cl', pass: 'clave-app', from: 'SLEP Digital <avisos@slepvalparaiso.cl>', rejectUnauthorized: false });
const decodeBody = (data: string) => {
  const parts = data.split(/\r\n\r\n/).filter((p) => p.trim());
  return Buffer.from(parts[parts.length - 1].replace(/\s+/g, ''), 'base64').toString('utf8');
};

describe('cliente SMTP', () => {
  it('arma el mensaje con asunto y remitente codificados, y cuerpo en base64', () => {
    const m = buildMessage({ from: 'SLEP Digital <avisos@slepvalparaiso.cl>', host: 'h' }, { to: 'ana@slepvalparaiso.cl', subject: 'Tienes 2 días por justificar', text: 'Hola Ana\n.punto' });
    expect(m).toContain('Subject: =?UTF-8?B?');
    expect(m).toContain('From: SLEP Digital <avisos@slepvalparaiso.cl>');
    expect(m).toContain('To: ana@slepvalparaiso.cl');
    expect(decodeBody(m)).toBe('Hola Ana\n.punto');
  });
  it('no permite inyectar cabeceras por el asunto ni el destinatario', async () => {
    const m = buildMessage({ from: 'a@b.cl', host: 'h' }, { to: 'x@y.cl', subject: 'Hola\r\nBcc: otro@z.cl', text: 't' });
    expect(m).not.toMatch(/\r\nBcc:/);
    await expect(sendMail(cfg(1), { to: 'x@y.cl\r\nBcc: z@z.cl', subject: 's', text: 't' })).rejects.toThrow('Destinatario inválido');
  });
  it('envía con TLS desde el inicio (modo del puerto 465)', async () => {
    const s = await fakeServer({ implicitTls: true });
    try {
      await sendMail({ ...cfg(s.port), secure: true }, { to: 'ana@slepvalparaiso.cl', subject: 'Pendientes', text: 'Hola' });
      expect(s.cap.lines).not.toContain('STARTTLS');
      expect(s.cap.lines.some((l) => l.startsWith('AUTH PLAIN'))).toBe(true);
      expect(decodeBody(s.cap.data)).toBe('Hola');
    } finally { s.close(); }
  });
  it('verifica el certificado del servidor por defecto', async () => {
    const s = await fakeServer({ implicitTls: true });
    try {
      await expect(sendMail({ ...cfg(s.port), secure: true, rejectUnauthorized: undefined }, { to: 'ana@slepvalparaiso.cl', subject: 's', text: 't' })).rejects.toThrow();
    } finally { s.close(); }
  });
  it('envía por STARTTLS y entrega usuario, remitente, destinatario y cuerpo', async () => {
    const s = await fakeServer({ implicitTls: false, offerStartTls: true });
    try {
      await sendMail(cfg(s.port), { to: 'ana@slepvalparaiso.cl', subject: 'Pendientes', text: 'Línea 1\r\n.Línea con punto' });
      expect(s.cap.lines).toContain('STARTTLS');
      const auth = s.cap.lines.find((l) => l.startsWith('AUTH PLAIN'))!;
      expect(Buffer.from(auth.slice(11), 'base64').toString()).toBe('\0avisos@slepvalparaiso.cl\0clave-app');
      expect(s.cap.lines).toContain('MAIL FROM:<avisos@slepvalparaiso.cl>');
      expect(s.cap.lines).toContain('RCPT TO:<ana@slepvalparaiso.cl>');
      expect(decodeBody(s.cap.data)).toBe('Línea 1\r\n.Línea con punto');
    } finally { s.close(); }
  });
  it('se niega a enviar en claro si el servidor no ofrece STARTTLS', async () => {
    const s = await fakeServer({ implicitTls: false, offerStartTls: false });
    try {
      await expect(sendMail(cfg(s.port), { to: 'ana@slepvalparaiso.cl', subject: 's', text: 't' })).rejects.toThrow('STARTTLS');
      expect(s.cap.lines.some((l) => l.startsWith('AUTH'))).toBe(false);
    } finally { s.close(); }
  });
  it('informa el rechazo de credenciales', async () => {
    const s = await fakeServer({ implicitTls: false, offerStartTls: true, authOk: false });
    try {
      await expect(sendMail(cfg(s.port), { to: 'ana@slepvalparaiso.cl', subject: 's', text: 't' })).rejects.toThrow('SMTP 535');
    } finally { s.close(); }
  });
});

describe('espaciado de envíos (MailGate)', () => {
  /** Reloj falso: dormir avanza el tiempo y se anota cuánto se esperó. */
  const clock = (rand: number[]) => {
    let t = 1_000_000;
    const waits: number[] = [];
    let i = 0;
    const gate = new MailGate(() => t, async (ms) => { waits.push(ms); t += ms; }, () => rand[i++ % rand.length]);
    return { gate, waits, advance: (ms: number) => { t += ms; }, sentAt: [] as number[], now: () => t };
  };
  const spacing = { minMs: 3000, maxMs: 7000 };
  it('el primer correo con el servidor en reposo sale de inmediato', async () => {
    const c = clock([0.5]);
    await c.gate.run(spacing, async () => 'ok');
    expect(c.waits).toEqual([]);
  });
  it('en una ráfaga, cada correo espera entre 3 y 7 segundos después del anterior', async () => {
    const c = clock([0, 0.5, 1, 0.25]);
    const order: number[] = [];
    await Promise.all([1, 2, 3, 4].map((n) => c.gate.run(spacing, async () => { order.push(n); return n; })));
    expect(order).toEqual([1, 2, 3, 4]); // de a uno y en orden
    expect(c.waits).toHaveLength(3); // el primero no espera
    for (const w of c.waits) { expect(w).toBeGreaterThanOrEqual(3000); expect(w).toBeLessThanOrEqual(7000); }
    expect(new Set(c.waits).size).toBeGreaterThan(1); // no es siempre la misma espera
  });
  it('si pasó más tiempo que la espera, el siguiente sale sin demora', async () => {
    const c = clock([1]);
    await c.gate.run(spacing, async () => 1);
    c.advance(8000);
    await c.gate.run(spacing, async () => 2);
    expect(c.waits).toEqual([]);
  });
  it('con espera cero (valor por defecto) nunca espera', async () => {
    const c = clock([0.5]);
    await Promise.all([1, 2, 3].map((n) => c.gate.run({ minMs: 0, maxMs: 0 }, async () => n)));
    expect(c.waits).toEqual([]);
  });
  it('un envío que falla no frena a los siguientes y su error llega a quien lo pidió', async () => {
    const c = clock([0.5]);
    const a = c.gate.run(spacing, async () => { throw new Error('rechazado'); });
    const b = c.gate.run(spacing, async () => 'sale');
    await expect(a).rejects.toThrow('rechazado');
    await expect(b).resolves.toBe('sale');
    expect(c.waits).toHaveLength(1);
  });
});