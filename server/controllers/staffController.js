import bcrypt from 'bcryptjs';
import { Op } from 'sequelize';
import { ROLES, User } from '../models/index.js';
import { compact, HttpError } from '../utils/http.js';
import { idParam, oneOf, str } from '../utils/validate.js';

async function fields(b, partial) {
  const password = str(b.password, 'Password', { required: !partial, min: 8, max: 100, trim: false });
  return compact({
    name: str(b.name, 'Name', { required: !partial, max: 100 }),
    username: str(b.username, 'Username', {
      required: !partial,
      min: 3,
      max: 50,
      pattern: /^[A-Za-z0-9_.-]+$/,
      patternMessage: 'Username may only use letters, numbers, dot, dash and underscore',
    }),
    email: str(b.email, 'Email', { max: 150, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, patternMessage: 'Email is not valid' }),
    phone: str(b.phone, 'Phone', { max: 20, pattern: /^[+\d][\d\s-]{5,19}$/, patternMessage: 'Phone is not valid' }),
    role: oneOf(b.role, 'Role', ROLES),
    status: oneOf(b.status, 'Status', ['ACTIVE', 'INACTIVE']),
    passwordHash: password ? await bcrypt.hash(password, 10) : undefined,
  });
}

/** Never leave the café without an active admin. */
async function assertOtherAdminExists(user) {
  const others = await User.count({ where: { role: 'ADMIN', status: 'ACTIVE', id: { [Op.ne]: user.id } } });
  if (!others) throw new HttpError(409, 'There must be at least one active admin');
}

export async function list(req, res) {
  res.json({ staff: await User.findAll({ order: [['role', 'ASC'], ['name', 'ASC']] }) });
}

/** Active staff names, for assigning orders. */
export async function active(req, res) {
  res.json({
    staff: await User.findAll({ where: { status: 'ACTIVE' }, attributes: ['id', 'name', 'role'], order: [['name', 'ASC']] }),
  });
}

export async function create(req, res) {
  const user = await User.create({ role: 'WAITER', ...(await fields(req.body || {}, false)) });
  res.status(201).json({ user });
}

export async function update(req, res) {
  const user = await User.findByPk(idParam(req.params.id));
  if (!user) throw new HttpError(404, 'Staff member not found');
  const data = await fields(req.body || {}, true);
  const losesAdmin = user.role === 'ADMIN' && ((data.role && data.role !== 'ADMIN') || data.status === 'INACTIVE');
  if (losesAdmin) {
    if (user.id === req.user.id) throw new HttpError(409, 'You cannot remove your own admin access');
    await assertOtherAdminExists(user);
  }
  await user.update(data);
  res.json({ user });
}

export async function remove(req, res) {
  const user = await User.findByPk(idParam(req.params.id));
  if (!user) throw new HttpError(404, 'Staff member not found');
  if (user.id === req.user.id) throw new HttpError(409, 'You cannot delete your own account');
  if (user.role === 'ADMIN') await assertOtherAdminExists(user);
  await user.destroy();
  res.status(204).end();
}
