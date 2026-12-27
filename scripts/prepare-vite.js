#!/usr/bin/env node
/** Restore Vite entry HTML before `vite` / `vite build`. */
import { copyFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
copyFileSync(join(root, 'index.vite.html'), join(root, 'index.html'));
console.log('Prepared index.html for Vite');
