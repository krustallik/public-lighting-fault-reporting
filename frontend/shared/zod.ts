import { z } from 'zod';

// By default zod builds functions from strings, which the Content-Security-Policy of the sites forbids.
z.config({ jitless: true });

export { z };
