#!/usr/bin/env node
'use strict';

require('../src/principal').lancer(process.argv.slice(2)).then(code => {
    process.exitCode = code;
});
