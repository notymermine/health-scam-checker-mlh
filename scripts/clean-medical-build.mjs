// Remove obsolete compiled medical exports without touching other modules' output.
import { rm } from 'node:fs/promises';
await rm(new URL('../dist/medical/', import.meta.url), { recursive: true, force: true });
