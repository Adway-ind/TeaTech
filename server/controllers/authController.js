import bcrypt from 'bcryptjs';
import { signToken } from '../middleware/auth.js';
import { User } from '../models/index.js';
import { HttpError } from '../utils/http.js';
import { str } from '../utils/validate.js';

// Compared against when the username does not exist, so response time does
// not reveal which usernames are real.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

export async function login(req, res) {
  const username = str(req.body?.username, 'Username', { required: true, max: 50 });
  const password = str(req.body?.password, 'Password', { required: true, max: 200, trim: false });
  const user = await User.scope('withPassword').findOne({ where: { username } });
  const ok = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
  if (!user || !ok) throw new HttpError(401, 'Wrong username or password');
  if (user.status !== 'ACTIVE') throw new HttpError(403, 'This account is disabled. Please contact the admin.');
  res.json({ token: signToken(user), user: user.toJSON() });
}

export function me(req, res) {
  res.json({ user: req.user });
}
