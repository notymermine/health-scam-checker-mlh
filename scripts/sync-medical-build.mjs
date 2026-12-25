// The app deploys committed artifacts. Run npm run build:deployed-medical
// after changing src/medical; never hand-edit the deployment copy.
import { cp } from 'node:fs/promises';
await cp(new URL('../dist/medical/', import.meta.url), new URL('../app/packages/medical-evidence/dist/medical/', import.meta.url), { recursive: true });
