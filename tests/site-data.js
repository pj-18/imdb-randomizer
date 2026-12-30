/** The repo under test, and its film list. SITE_ROOT points at another checkout. */

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const ROOT = resolve(process.env.SITE_ROOT ?? '.');

export const { movies } = JSON.parse(readFileSync(join(ROOT, 'movies.json'), 'utf8'));
