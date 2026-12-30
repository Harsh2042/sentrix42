import readline from 'node:readline';
import {
  ROOT_USERNAME,
  ROLES,
  createUser,
  loadUsers,
  validatePassword,
  validateUsername,
} from './auth.js';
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
  console.log(`Sentrix 2 — Add Account (data dir: ${config.dataDir})`);
  console.log(`Note: Passwords are typed hidden and stored only as scrypt hashes.`);

  if (!process.stdin.isTTY) {
    console.error('Interactive terminal required so password input stays hidden.');
    process.exit(1);
  }

  const existing = loadUsers();
  const hasRoot = existing.some((u) => u.isRoot || u.username.toLowerCase() === ROOT_USERNAME);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const username = await promptVisible(rl, 'Enter username (3-32 chars): ');
  const userErr = validateUsername(username);
  if (userErr) {
    rl.close();
    console.error(`Failed: ${userErr}`);
    process.exit(1);
  }

  const isRootAttempt = username.toLowerCase() === ROOT_USERNAME;
  let role = 'Admin';
  if (isRootAttempt) {
    if (hasRoot) {
      rl.close();
      console.error(`Refused: root account "${ROOT_USERNAME}" already exists.`);
      process.exit(1);
    }
    console.log(`Creating root account "${ROOT_USERNAME}" with full Admin access.`);
  } else {
    const rawRole = await promptVisible(rl, `Enter role (${ROLES.join('/')}) [Admin]: `);
    const picked = rawRole || 'Admin';
    const match = ROLES.find((r) => r.toLowerCase() === picked.toLowerCase());
    if (!match) {
      rl.close();
      console.error(`Failed: role must be one of ${ROLES.join(', ')}.`);
      process.exit(1);
    }
    role = match;
  }
  rl.close();

  const pw1 = await promptHidden(`Enter password for "${username}" (min 8 chars, hidden): `);
  const pwErr = validatePassword(pw1, username);
  if (pwErr) {
    console.error(`Failed: ${pwErr}`);
    process.exit(1);
  }

  const pw2 = await promptHidden('Confirm password (hidden): ');
  if (pw1 !== pw2) {
    console.error('Failed: passwords do not match.');
    process.exit(1);
  }

  const res = createUser({
    username,
    password: pw1,
    role,
    actor: { username: 'cli-owner', role: 'Admin', isRoot: true },
    isSetup: true,
    isRoot: isRootAttempt,
  });

  if (!res.ok) {
    console.error(`Failed: ${res.error}`);
    process.exit(1);
  }

  console.log(
    `${res.user.isRoot ? 'Root Admin' : res.user.role} account "${res.user.username}" created successfully.`
  );
}

main().catch((err) => {
  console.error('Account creation failed:', err.message);
  process.exit(1);
});
