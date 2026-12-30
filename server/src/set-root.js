import readline from 'node:readline';
import { assignRootUser } from './auth.js';
import { config } from './config.js';

function promptVisible(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main() {
  console.log(`Sentrix 2 — Assign Single Root Admin (data dir: ${config.dataDir})`);
  console.log('Note: Local laptop CLI only. Passwords are never read, printed, or changed.');

  let username = (process.argv[2] || '').trim();
  if (!username) {
    if (!process.stdin.isTTY) {
      console.error('Provide the target Admin username as an argument or run interactively.');
      process.exit(1);
    }
    username = await promptVisible('Enter existing Admin username to make root: ');
  }

  const res = assignRootUser(username);
  if (!res.ok) {
    console.error(`Failed: ${res.error}`);
    process.exit(1);
  }
  console.log(
    `Updated: "${res.user.username}" is now the only root Admin (isRoot: true; cleared root from ${res.demotedCount} other account(s)). Password untouched.`
  );
}

main().catch((err) => {
  console.error('Failed:', err.message);
  process.exit(1);
});
