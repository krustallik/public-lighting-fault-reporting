import { createInterface } from 'node:readline/promises';
import { stdin, stderr } from 'node:process';
import { createFirstAdminPool } from '../db/firstAdminPool.js';
import { createFirstAdmin, findFirstAdmin, resetFirstAdminPassword } from '../services/firstAdmin.service.js';

function readHidden(prompt: string): Promise<string> {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    return Promise.reject(new Error('Run this command in an interactive terminal.'));
  }
  stderr.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  return new Promise((resolve, reject) => {
    const bytes: number[] = [];
    const cleanup = () => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stderr.write('\n');
    };
    const onData = (chunk: Buffer) => {
      for (const byte of chunk) {
        if (byte === 3) {
          cleanup();
          reject(new Error('Cancelled, nothing was changed.'));
          return;
        }
        if (byte === 10 || byte === 13) {
          cleanup();
          resolve(Buffer.from(bytes).toString('utf8'));
          return;
        }
        if (byte === 8 || byte === 127) {
          // A letter with an accent takes more than one byte; the first of them does not look like 10xxxxxx.
          while (bytes.length > 0 && (bytes.pop()! & 0xc0) === 0x80);
          continue;
        }
        if (byte >= 32) bytes.push(byte);
      }
    };
    stdin.on('data', onData);
  });
}

async function readNewPassword(): Promise<string> {
  const password = await readHidden('New password (hidden, at least 12 characters): ');
  if (password !== (await readHidden('The same password again: ')))
    throw new Error('The passwords do not match. Nothing was changed.');
  return password;
}

async function ask(question: string): Promise<string> {
  const prompt = createInterface({ input: stdin, output: stderr });
  try {
    return await prompt.question(question);
  } finally {
    prompt.close();
  }
}

/** Creates the first administrator, or gives the existing one a new password. */
async function main(): Promise<void> {
  const pool = createFirstAdminPool(process.env);
  try {
    const existing = await findFirstAdmin(pool);
    if (existing) {
      console.error(`The first administrator is ${existing.username}.`);
      await resetFirstAdminPassword(pool, await readNewPassword());
      console.info('The password was changed.');
      return;
    }
    const username = await ask('User name: ');
    const fullName = (await ask('Full name (optional): ')).trim();
    const password = await readNewPassword();
    await createFirstAdmin(pool, { username, password, ...(fullName ? { fullName } : {}) });
    console.info('The first administrator was created.');
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'The command failed.');
  process.exitCode = 1;
});
