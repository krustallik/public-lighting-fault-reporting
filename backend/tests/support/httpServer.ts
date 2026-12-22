import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

let server: Server | undefined;

/** Serves the application on a free port and returns its address. One at a time. */
export async function listen(app: RequestListener): Promise<string> {
  await stopListening();
  server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject);
    server!.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export async function stopListening(): Promise<void> {
  const running = server;
  server = undefined;
  if (running)
    await new Promise<void>((resolve) => {
      running.close(() => resolve());
    });
}
