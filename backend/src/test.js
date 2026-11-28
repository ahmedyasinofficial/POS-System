'use strict';

/**
 * Basic syntax & module integrity smoke test
 */
require('dotenv').config();

console.log('🧪 Running Backend Smoke Tests...');

try {
  const app = require('./index');
  console.log('  ✅ Express App loaded successfully');

  const auth = require('./middleware/auth');
  console.log('  ✅ Auth Middleware loaded successfully');

  const db = require('./db');
  console.log('  ✅ DB module loaded successfully');

  const routes = [
    './routes/auth',
    './routes/products',
    './routes/sales',
    './routes/clients',
    './routes/prescriptions',
    './routes/inventory',
    './routes/dashboard',
    './routes/sync'
  ];

  routes.forEach(r => {
    require(r);
    console.log(`  ✅ Route [${r}] loaded successfully`);
  });

  console.log('\n🎉 All backend modules passed smoke testing!\n');
  process.exit(0);
} catch (err) {
  console.error('\n❌ Smoke test failed with error:\n', err);
  process.exit(1);
}
