const path = require('path');
const tsConfigPaths = require('tsconfig-paths');

// Register tsconfig-paths to resolve '@/...' to compiled files under ./dist
tsConfigPaths.register({
  baseUrl: path.join(__dirname, 'dist'),
  paths: { '@/*': ['*'] }
});

// Start the built app
require('./dist/index.js');
