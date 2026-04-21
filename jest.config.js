module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/__tests__/**/*.test.js'],
  collectCoverageFrom: [
    'src/**/*.js',
    '!src/**/__tests__/**',
    '!src/app.js',
    '!src/config/**'
  ],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js']
};