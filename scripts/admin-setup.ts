import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { hashPassword } from '../src/lib/auth';
import { buildOtpAuthUri, generateBase32Secret } from '../src/lib/totp';

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function upsertEnvVars(envPath: string, updates: Record<string, string>): void {
  const existingLines = fs.existsSync(envPath)
    ? fs.readFileSync(envPath, 'utf8').split(/\r?\n/)
    : [];

  const keysLeft = new Set(Object.keys(updates));
  const nextLines = existingLines.map((line) => {
    const match = line.match(/^([A-Z0-9_]+)=/);
    if (!match) return line;
    const key = match[1];
    if (key in updates) {
      keysLeft.delete(key);
      return `${key}=${updates[key]}`;
    }
    return line;
  });

  if (nextLines.length > 0 && nextLines[nextLines.length - 1] !== '') {
    nextLines.push('');
  }
  for (const key of keysLeft) {
    nextLines.push(`${key}=${updates[key]}`);
  }

  const tmpPath = `${envPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, `${nextLines.join('\n')}\n`, { mode: 0o600 });
  fs.renameSync(tmpPath, envPath);
  fs.chmodSync(envPath, 0o600);
}

async function main() {
  const envPath = path.resolve(import.meta.dir, '..', '.env');
  const cliUser = getArg('--username');
  const cliPass = getArg('--password');
  const cliTotp = hasFlag('--enable-totp');
  const autoWrite = hasFlag('--write');

  let username = cliUser?.trim() || '';
  let password = cliPass || '';
  let enableTotp = cliTotp;

  const isInteractive = !cliPass && process.stdin.isTTY;

  if (isInteractive) {
    const rl = readline.createInterface({ input, output });
    try {
      console.log('');
      console.log('Feel the Game — Admin Security Setup');
      console.log('------------------------------------');
      const u = await rl.question('Admin username [admin]: ');
      username = u.trim() || 'admin';

      password = await rl.question('Strong admin password (min 12 chars): ');
      const confirm = await rl.question('Confirm password: ');
      if (password !== confirm) {
        console.error('\nERROR: Passwords do not match.');
        process.exit(1);
      }

      const totpAns = await rl.question(
        'Enable 2FA Authenticator App (TOTP)? (y/N): '
      );
      enableTotp = totpAns.trim().toLowerCase() === 'y';
    } finally {
      rl.close();
    }
  } else {
    username = username || 'admin';
  }

  if (password.length < 12) {
    console.error('\nERROR: Admin password must be at least 12 characters long.');
    process.exit(1);
  }

  const passwordHash = hashPassword(password);
  const sessionSecret = crypto.randomBytes(32).toString('base64url');
  const totpSecret = enableTotp ? generateBase32Secret(20) : '';

  const envUpdates: Record<string, string> = {
    ADMIN_USERNAME: username,
    ADMIN_PASSWORD_HASH: passwordHash,
    ADMIN_SESSION_SECRET: sessionSecret,
    ADMIN_TOTP_SECRET: totpSecret,
  };

  if (autoWrite || isInteractive) {
    upsertEnvVars(envPath, envUpdates);
    console.log(`\nSaved credentials to ${envPath} (permissions: 600, gitignored).`);
  } else {
    console.log('\nAdd these environment variables to your host / .env:');
    for (const [k, v] of Object.entries(envUpdates)) {
      console.log(`${k}=${v}`);
    }
  }

  if (enableTotp && totpSecret) {
    const uri = buildOtpAuthUri({
      issuer: 'Feel the Game Admin',
      account: username,
      secret: totpSecret,
    });
    console.log('\n2FA Authenticator Setup (TOTP):');
    console.log(`  Secret key:  ${totpSecret}`);
    console.log(`  otpauth URI: ${uri}`);
    console.log('  Add the secret key manually in Google Authenticator, Authy, or 1Password.');
  }

  console.log('\nNext step: restart the server and open /admin to sign in.\n');
}

await main();
