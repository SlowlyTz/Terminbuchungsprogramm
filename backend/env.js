import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Variables that are already set take precedence over the file.
const envFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
