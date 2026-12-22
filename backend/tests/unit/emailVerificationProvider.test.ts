import { createServer, type AddressInfo, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EmailDeliveryError,
  SmtpEmailVerificationProvider,
} from '../../src/services/emailVerification/emailVerificationProvider.js';

let server: Server;

/** A mail server that writes down everything it is told. */
async function mailServer(answers: { rcpt?: string; extensions?: string[] } = {}) {
  const heard: string[] = [];
  let inMessage = false;
  server = createServer((socket) => {
    socket.on('error', () => undefined);
    socket.write('220 mail.example.test ESMTP\r\n');
    let rest = '';
    socket.on('data', (chunk) => {
      const lines = (rest + chunk.toString('utf8')).split('\r\n');
      rest = lines.pop() ?? '';
      for (const line of lines) {
        heard.push(line);
        if (inMessage) {
          if (line === '.') {
            inMessage = false;
            socket.write('250 queued\r\n');
          }
        } else if (line.startsWith('EHLO')) {
          const offered = ['mail.example.test', ...(answers.extensions ?? [])];
          socket.write(offered.map((name, i) => `250${i === offered.length - 1 ? ' ' : '-'}${name}\r\n`).join(''));
        } else if (line.startsWith('RCPT')) socket.write(`${answers.rcpt ?? '250 ok'}\r\n`);
        else if (line === 'DATA') {
          inMessage = true;
          socket.write('354 go on\r\n');
        } else if (line === 'STARTTLS') socket.write('502 not here\r\n');
        else if (line === 'QUIT') socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { heard, port: (server.address() as AddressInfo).port };
}

afterEach(
  () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
    }),
);

const settings = (port: number) => ({ host: '127.0.0.1', port, user: '', password: '', from: 'lighting@example.test' });

describe('sending the code by e-mail', () => {
  it.each([
    ['en' as const, 'Subject: Email verification code'],
    ['sk' as const, 'Subject: =?UTF-8?'],
  ])('hands the mail server one message in %s with the code for exactly one recipient', async (locale, subject) => {
    const { heard, port } = await mailServer();
    await new SmtpEmailVerificationProvider(settings(port)).sendVerificationCode({
      email: 'resident@example.test',
      code: '123456',
      locale,
    });

    expect(heard).toContain('MAIL FROM:<lighting@example.test>');
    expect(heard.filter((line) => line.startsWith('RCPT'))).toEqual(['RCPT TO:<resident@example.test>']);
    expect(heard.some((line) => line.startsWith(subject))).toBe(true);
    expect(heard.join('\n')).toContain('123456');
  });

  it('never sends the password to a server that offers no encryption', async () => {
    const { heard, port } = await mailServer({ extensions: ['AUTH PLAIN LOGIN'] });
    const provider = new SmtpEmailVerificationProvider({ ...settings(port), user: 'lighting', password: 'synthetic' });

    await expect(
      provider.sendVerificationCode({ email: 'r@example.test', code: '654321', locale: 'sk' }),
    ).rejects.toBeInstanceOf(EmailDeliveryError);
    expect(heard.some((line) => line.startsWith('AUTH') || line.startsWith('MAIL'))).toBe(false);
  });

  it('gives one general error, without the words of the mail server, when it refuses or does not answer', async () => {
    const { port } = await mailServer({ rcpt: '550 private answer about r@example.test' });
    const send = (to: number) =>
      new SmtpEmailVerificationProvider(settings(to)).sendVerificationCode({
        email: 'r@example.test',
        code: '654321',
        locale: 'sk',
      });

    await expect(send(port)).rejects.toThrow(/^Email verification delivery failed\.$/);
    await expect(send(1)).rejects.toThrow(/^Email verification delivery failed\.$/);
  });
});
