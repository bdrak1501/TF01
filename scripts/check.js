'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
function check(entry) {
    if (fs.statSync(entry).isDirectory()) {
        for (const child of fs.readdirSync(entry)) check(path.join(entry, child));
    } else if (entry.endsWith('.js')) execFileSync(process.execPath, ['--check', entry], { stdio: 'inherit' });
}
for (const entry of ['server.js', 'pricing.js', 'payment.js', 'src', 'tests', 'docs', 'scripts']) check(entry);
