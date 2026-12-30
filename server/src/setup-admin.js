import readline from 'node:readline';
import { ROOT_USERNAME, createUser, hasAdminUser, validatePassword, validateUsername } from './auth.js';
import { config } from './config.js';

function promptVisible(rl, question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(answer.trim()));
  });
}

function promptHidden(question) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(question);
    let value = '';

    const onData = (char) => {
      const s = char.toString('utf8');
      if (s === '\n' || s === '\r' || s === '\u0004') {
        stdin.setRawMode?.(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        stdout.write('\n');
        resolve(value);
      } else if (s === '\u0003') {
        stdin.setRawMode?.(false);
        stdout.write('\n');
        process.exit(130);
      } else if (s === '\u007f' || s === '\b') {
        if (value.length > 0) value = value.slice(0, -1);
      } else {
        value += s;
      }
    };

    stdin.resume();
    stdin.setRawMode?.(true);
    stdin.on('data', onData);
  });
}

async function main() {
  console.log(`Sentrix 2 — First Admin Setup (data dir: ${config.dataDir})`);

  if (hasAdminUser()) {
    console.error('Refused: an Admin account already exists. Use the Admin UI/API to manage additional users.');
    process.exit(1);
  }

  let username = process.env.ADMIN_USERNAME?.trim() || '';
  let password = process.env.ADMIN_PASSWORD || '';

  if (username && password) {
    // Non-interactive mode via env vars (never CLI argv flags).
    const isRoot = username.toLowerCase() === ROOT_USERNAME || process.env.ADMIN_IS_ROOT === 'true';
    const res = createUser({ username, password, role: 'Admin', isSetup: true, isRoot });
    if (!res.ok) {
      console.error(`Failed: ${res.error}`);
      process.exit(1);
    }
    console.log(`${res.user.isRoot ? 'Root Admin' : 'Admin'} account "${res.user.username}" created successfully.`);
    return;
  }

  if (!process.stdin.isTTY) {
    console.error('Interactive terminal required (or set ADMIN_USERNAME and ADMIN_PASSWORD env vars).');
    process.exit(1);
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  username = await promptVisible(rl, `Enter root Admin username [${ROOT_USERNAME}]: `);
  if (!username) username = ROOT_USERNAME;
  rl.close();

  const userErr = validateUsername(username);
  if (userErr) {
    console.error(`Failed: ${userErr}`);
    process.exit(1);
  }

  const pw1 = await promptHidden('Enter Admin password (min 8 chars, hidden): ');
  const pwErr = validatePassword(pw1, username);
  if (pwErr) {
    console.error(`Failed: ${pwErr}`);
    process.exit(1);
  }

  const pw2 = await promptHidden('Confirm Admin password (hidden): ');
  if (pw1 !== pw2) {
    console.error('Failed: passwords do not match.');
    process.exit(1);
  }

  const res = createUser({ username, password: pw1, role: 'Admin', isSetup: true, isRoot: true });
  if (!res.ok) {
    console.error(`Failed: ${res.error}`);
    process.exit(1);
  }

  console.log(`Root Admin account "${res.user.username}" created successfully. You can now add teammates with "npm run add-user".`);
}

main().catch((err) => {
  console.error('Setup failed:', err.message);
  process.exit(1);
});
