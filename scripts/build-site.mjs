#!/usr/bin/env node
/**
 * Collects the files that make up the site into _site/, which is what gets deployed and tested. Nothing is
 * changed on the way: this only leaves out the tests, the scripts and the rest.
 *
 * A new file the site needs has to be added here.
 *
 * Usage: npm run site (after npm run data:pull, which gets movies.json)
 */

import { cp, mkdir, readFile, rm } from 'node:fs/promises';

const FILES = ['index.html', 'styles.css', 'favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'og.jpg', 'js', 'fonts', 'movies.json'];

const at = (path) => new URL(`../${path}`, import.meta.url);

const list = await readFile(at('movies.json'), 'utf8').catch(() => {
  throw new Error('There is no movies.json. Get it with: npm run data:pull');
});
if (!JSON.parse(list).movies?.length) throw new Error('movies.json has no films in it');

await rm(at('_site'), { recursive: true, force: true });
await mkdir(at('_site'));
for (const file of FILES) await cp(at(file), at(`_site/${file}`), { recursive: true });
console.log(`Collected the site into _site/: ${FILES.join(', ')}`);
