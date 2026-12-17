import 'dotenv/config';

const uri = process.env.MONGODB_URI || '';
let parsedUri;
try { parsedUri = new URL(uri); } catch { /* report a safe format result below */ }
const database = (uri.match(/^mongodb\+srv:\/\/[^/]+\/([^?]*)/) || [])[1] || '';
const uriHasExample = parsedUri ? /^(?:<[^>]+>|DB_USER|USER|USERNAME)$/i.test(parsedUri.username) || /^(?:<[^>]+>|DB_PASSWORD|PASSWORD)$/i.test(parsedUri.password) : true;
let users = [];
let jsonParses = false;
try {
  users = JSON.parse(process.env.APP_USERS_JSON || '');
  jsonParses = true;
} catch { /* never print the environment value */ }
const usersValid = Array.isArray(users) && users.length >= 2 && users.every(user =>
  user?.email && !/example\.com/i.test(user.email) && /^\$2[aby]\$/.test(user.passwordHash || '') && !/REPLACE/i.test(user.passwordHash)
);
const checks = [
  ['Mongo URI', parsedUri?.protocol === 'mongodb+srv:' && !!parsedUri.hostname && !!parsedUri.username && !!parsedUri.password && database === 'ourweek' && !uriHasExample],
  ['Household users JSON', jsonParses && usersValid],
  ['JWT secret length', (process.env.JWT_SECRET || '').length >= 32],
  ['Web origin', !!process.env.WEB_ORIGIN]
];
for (const [label, passed] of checks) console.log(`${passed ? 'OK' : 'FIX'} ${label}`);
if (parsedUri) console.log(`  Scheme: ${parsedUri.protocol === 'mongodb+srv:' ? 'OK' : 'FIX'}; host: ${!!parsedUri.hostname ? 'OK' : 'FIX'}; username/password present: ${!!parsedUri.username && !!parsedUri.password ? 'yes' : 'no'}; database name: ${database === 'ourweek' ? 'ourweek' : database ? 'other' : 'missing'}; username/password placeholders: ${uriHasExample}`);
if (jsonParses && Array.isArray(users)) {
  console.log(`Configured household accounts: ${users.length}`);
  users.forEach((user, index) => console.log(`  Account ${index + 1}: email set ${!!user.email}; sample email ${/example\.com/i.test(user.email || '')}; bcrypt hash ${/^\$2[aby]\$/.test(user.passwordHash || '') ? 'OK' : 'FIX'}; hash length ${(user.passwordHash || '').length}`));
} else console.log('  APP_USERS_JSON could not be parsed; use one single-line JSON array.');
if (!checks.every(([, passed]) => passed)) process.exitCode = 1;
