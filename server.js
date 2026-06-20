const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
app.use(cors());
app.use(express.json());

const DB_PATH = path.join(__dirname, 'data', 'db.json');
const DAILY_LIMIT = 5;
const TASK_REWARDS = { discord: 2, linkvertise: 1 };

// Whitelist packages - defined server-side so the client can't fake costs
const PACKAGES = [
  { id: '6hrs', label: '6hrs', credits: 2, hours: 6 },
  { id: '12hrs', label: '12hrs', credits: 3, hours: 12 },
  { id: '1day', label: '1day', credits: 4, hours: 24 },
  { id: '3days', label: '3days', credits: 6, hours: 72 },
  { id: '5days', label: '5days', credits: 9, hours: 120 },
  { id: '7days', label: '7days', credits: 11, hours: 168 },
  { id: '15days', label: '15days', credits: 21, hours: 360, badge: 'Best value' },
];

// ---------- File-based "database" ----------
function readDB() {
  if (!fs.existsSync(DB_PATH)) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    fs.writeFileSync(DB_PATH, JSON.stringify({ users: {} }, null, 2));
  }
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

function writeDB(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

function generateToken() {
  return crypto.randomBytes(12).toString('hex');
}

function getOrCreateUser(db, hwid) {
  if (!db.users[hwid]) {
    db.users[hwid] = {
      hwid,
      token: generateToken(),
      credits: 0,
      earnedToday: 0,
      lastEarnReset: new Date().toDateString(),
      whitelistActive: false,
      whitelistExpiry: null,
      tasksCompleted: {},
      createdAt: new Date().toISOString(),
    };
  }
  return db.users[hwid];
}

function resetDailyIfNeeded(user) {
  const today = new Date().toDateString();
  if (user.lastEarnReset !== today) {
    user.earnedToday = 0;
    user.lastEarnReset = today;
    user.tasksCompleted = {};
  }
}

function checkExpiry(user) {
  if (user.whitelistActive && user.whitelistExpiry) {
    if (new Date() > new Date(user.whitelistExpiry)) {
      user.whitelistActive = false;
      user.whitelistExpiry = null;
    }
  }
}

function isValidHwid(hwid) {
  return typeof hwid === 'string' && hwid.length > 0 && hwid.length < 200;
}

// ---------- Routes ----------

// Get packages list (so frontend doesn't hardcode prices)
app.get('/api/packages', (req, res) => {
  res.json({ success: true, packages: PACKAGES });
});

// Get or create a user by HWID
app.get('/api/user/:hwid', (req, res) => {
  const { hwid } = req.params;
  if (!isValidHwid(hwid)) return res.status(400).json({ success: false, message: 'Invalid HWID' });

  const db = readDB();
  const user = getOrCreateUser(db, hwid);
  resetDailyIfNeeded(user);
  checkExpiry(user);
  writeDB(db);

  res.json({ success: true, user });
});

// Earn credits from a task (discord join, linkvertise, etc.)
app.post('/api/earn', (req, res) => {
  const { hwid, task } = req.body;
  if (!isValidHwid(hwid)) return res.status(400).json({ success: false, message: 'Invalid HWID' });
  if (!TASK_REWARDS[task]) return res.status(400).json({ success: false, message: 'Invalid task' });

  const db = readDB();
  const user = getOrCreateUser(db, hwid);
  resetDailyIfNeeded(user);

  if (task === 'discord' && user.tasksCompleted.discord) {
    return res.json({ success: false, message: 'Already claimed today', user });
  }

  if (user.earnedToday >= DAILY_LIMIT) {
    return res.json({ success: false, message: 'Daily limit reached', user });
  }

  const reward = TASK_REWARDS[task];
  user.credits += reward;
  user.earnedToday += reward;
  if (task === 'discord') user.tasksCompleted.discord = new Date().toISOString();

  writeDB(db);
  res.json({ success: true, user });
});

// Gift credits to another user via their token
app.post('/api/gift', (req, res) => {
  const { fromHwid, toToken, amount } = req.body;
  const amt = parseInt(amount, 10);

  if (!isValidHwid(fromHwid)) return res.status(400).json({ success: false, message: 'Invalid HWID' });
  if (!toToken || !amt || amt <= 0) {
    return res.status(400).json({ success: false, message: 'Invalid token or amount' });
  }

  const db = readDB();
  const sender = getOrCreateUser(db, fromHwid);

  if (sender.credits < amt) {
    return res.json({ success: false, message: 'Not enough credits' });
  }

  const recipient = Object.values(db.users).find((u) => u.token === toToken);
  if (!recipient) {
    return res.json({ success: false, message: 'Recipient token not found' });
  }
  if (recipient.hwid === fromHwid) {
    return res.json({ success: false, message: "You can't gift yourself" });
  }

  sender.credits -= amt;
  recipient.credits += amt;

  writeDB(db);
  res.json({ success: true, user: sender });
});

// Redeem credits for whitelist time
app.post('/api/redeem', (req, res) => {
  const { hwid, packageId } = req.body;
  if (!isValidHwid(hwid)) return res.status(400).json({ success: false, message: 'Invalid HWID' });

  const pkg = PACKAGES.find((p) => p.id === packageId);
  if (!pkg) return res.status(400).json({ success: false, message: 'Invalid package' });

  const db = readDB();
  const user = getOrCreateUser(db, hwid);
  resetDailyIfNeeded(user);
  checkExpiry(user);

  if (user.credits < pkg.credits) {
    return res.json({ success: false, message: 'Not enough credits', user });
  }

  user.credits -= pkg.credits;

  // Stack onto existing time if whitelist is already active
  const base =
    user.whitelistActive && user.whitelistExpiry && new Date(user.whitelistExpiry) > new Date()
      ? new Date(user.whitelistExpiry)
      : new Date();
  base.setHours(base.getHours() + pkg.hours);

  user.whitelistActive = true;
  user.whitelistExpiry = base.toISOString();

  writeDB(db);
  res.json({ success: true, user });
});

// Used by the Roblox game to verify whitelist status before opening the admin panel
app.get('/api/check-whitelist/:hwid', (req, res) => {
  const { hwid } = req.params;
  if (!isValidHwid(hwid)) return res.status(400).json({ success: false, message: 'Invalid HWID' });

  const db = readDB();
  const user = db.users[hwid];

  if (!user) {
    return res.json({ success: true, whitelisted: false });
  }

  checkExpiry(user);
  writeDB(db);

  res.json({
    success: true,
    whitelisted: user.whitelistActive,
    expiry: user.whitelistExpiry,
  });
});

app.get('/', (req, res) => {
  res.send('Project Nebula whitelist API is running.');
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Project Nebula backend running on port ${PORT}`));
