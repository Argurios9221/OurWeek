import bcrypt from 'bcryptjs';

if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
  console.error('Run this command in the VS Code terminal so the password can be entered without echo.');
  process.exit(1);
}

function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    let value = '';
    process.stdout.write(prompt);
    input.setRawMode(true);
    input.resume();
    const onData = chunk => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\u0003') {
          cleanup();
          reject(new Error('Cancelled.'));
          return;
        }
        if (char === '\r' || char === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ') value += char;
      }
    };
    const cleanup = () => {
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
    };
    input.on('data', onData);
  });
}

try {
  const password = await readHidden('New household login password (at least 12 chars): ');
  if (password.length < 12) throw new Error('Use a password with at least 12 characters.');
  const passwordHash = await bcrypt.hash(password, 12);
  console.log(`Bcrypt hash (place this in api/.env; do not share the password):\n${passwordHash}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
