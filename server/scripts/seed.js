/*
 * Adds starter data to an empty database: two staff logins, a sample menu and
 * eight tables. Safe to run again - each part is skipped if data already exists.
 *
 *   npm run seed
 */
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { connectDatabase, explainDbError, sequelize } from '../config/database.js';
import { CafeTable, Category, Product, User } from '../models/index.js';
import { getSettings } from '../services/settingsService.js';

// Starter logins - change these passwords from Admin > Staff after first login.
const STAFF = [
  { name: 'Café Admin', username: 'admin', password: 'Admin@12345', role: 'ADMIN' },
  { name: 'Waiter One', username: 'waiter', password: 'Waiter@12345', role: 'WAITER' },
];

const MENU = {
  Tea: [
    ['Masala Tea', 20, 'Classic chai brewed with ginger, cardamom and spices.'],
    ['Ginger Tea', 20, 'Strong tea with fresh crushed ginger.'],
    ['Lemon Tea', 25, 'Light black tea with a squeeze of lemon.'],
    ['Green Tea', 30, 'Refreshing green tea, no milk.'],
  ],
  Coffee: [
    ['Filter Coffee', 30, 'South Indian decoction coffee with frothy milk.'],
    ['Cappuccino', 90, 'Espresso with steamed milk foam.'],
    ['Cold Coffee', 110, 'Chilled blended coffee with ice cream.'],
  ],
  Snacks: [
    ['French Fries', 90, 'Crispy salted fries with ketchup.'],
    ['Samosa', 20, 'Spiced potato filling in a crisp pastry.'],
    ['Veg Puff', 25, 'Flaky puff pastry with spiced vegetables.'],
    ['Chicken Puff', 35, 'Flaky puff pastry with spiced chicken.'],
  ],
  Sandwiches: [
    ['Chicken Sandwich', 120, 'Fresh grilled chicken sandwich with vegetables and sauce.'],
    ['Veg Grilled Sandwich', 90, 'Grilled sandwich with vegetables and cheese.'],
  ],
  Burgers: [
    ['Chicken Burger', 140, 'Crispy chicken patty, lettuce and mayo.'],
    ['Veg Burger', 110, 'Crunchy vegetable patty with house sauce.'],
  ],
  Desserts: [
    ['Chocolate Cake', 80, 'Rich, moist chocolate cake slice.'],
    ['Brownie', 70, 'Fudgy walnut brownie.'],
  ],
  'Cold Drinks': [
    ['Lime Soda', 40, 'Fresh lime with soda - sweet or salted.'],
    ['Mint Mojito', 90, 'Mint, lime and soda over ice.'],
  ],
};

async function seed() {
  await connectDatabase();
  await getSettings();

  if ((await User.count()) === 0) {
    for (const s of STAFF) {
      await User.create({ name: s.name, username: s.username, role: s.role, passwordHash: await bcrypt.hash(s.password, 10) });
    }
    console.log('Created staff logins:');
    for (const s of STAFF) console.log(`  ${s.role.padEnd(6)}  username: ${s.username}   password: ${s.password}`);
    console.log('  -> change these passwords after your first login.');
  } else {
    console.log('Staff already exist - skipped.');
  }

  if ((await Category.count()) === 0) {
    let order = 0;
    for (const [categoryName, items] of Object.entries(MENU)) {
      const category = await Category.create({ name: categoryName, sortOrder: order++ });
      await Product.bulkCreate(
        items.map(([name, price, description], i) => ({ categoryId: category.id, name, price, description, sortOrder: i })),
      );
    }
    console.log(`Created ${Object.keys(MENU).length} categories with sample products.`);
  } else {
    console.log('Menu already exists - skipped.');
  }

  if ((await CafeTable.count()) === 0) {
    for (let i = 1; i <= 8; i++) {
      await CafeTable.create({
        tableNumber: String(i).padStart(2, '0'),
        capacity: i <= 4 ? 2 : 4,
        qrToken: crypto.randomBytes(12).toString('base64url'),
      });
    }
    console.log('Created tables 01-08.');
  } else {
    console.log('Tables already exist - skipped.');
  }
}

seed()
  .then(() => console.log('Seed complete.'))
  .catch((err) => {
    console.error('Seed failed:', explainDbError(err));
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
