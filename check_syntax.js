try {
  require('./src/controllers/user.controller.js');
  console.log('User controller loaded successfully');
} catch (err) {
  console.error('Failed to load user controller:', err);
  process.exit(1);
}
