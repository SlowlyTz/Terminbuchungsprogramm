const path = require('node:path');

module.exports = {
  apps: [
    {
      name: 'terminbuchung',
      cwd: path.join(__dirname, 'backend'),
      script: 'server.js',
      env: { NODE_ENV: 'production', PORT: 3000 },
    },
  ],
};
