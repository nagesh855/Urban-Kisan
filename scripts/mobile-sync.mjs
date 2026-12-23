// Builds the web app, adds the offline screen, and syncs the Android project.
// Usage: npm run mobile:sync   (CAP_SERVER_URL=... to point the app at another server)
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const serverUrl = (process.env.CAP_SERVER_URL || 'https://urbankisan-ai.onrender.com').replace(/\/+$/, '');
const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'inherit', env: process.env });

console.log(`\nUrbanKisan Android app -> ${serverUrl}\n`);
// The bundled app sends its API calls to this server.
process.env.VITE_API_ORIGIN = serverUrl;
run('npm run build');

const offline = fs.readFileSync(path.join(root, 'mobile', 'offline.html'), 'utf8').replaceAll('__SERVER_URL__', serverUrl);
fs.writeFileSync(path.join(root, 'dist', 'offline.html'), offline);

if (!fs.existsSync(path.join(root, 'android'))) run('npx cap add android');
run('npx cap sync android');
