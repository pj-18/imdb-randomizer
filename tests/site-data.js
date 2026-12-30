/** The film list under test. SITE_ROOT points at another copy of the site. */

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const ROOT = resolve(process.env.SITE_ROOT ?? '.');

export const { movies } = JSON.parse(readFileSync(join(ROOT, 'movies.json'), 'utf8'));
