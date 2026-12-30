/** The daily refresh: what its workflow reports, and that film ids never change. No browser. */

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { ROOT, movies } from './site-data.js';

test.describe('the summary on the run’s page', () => {
  /** The summary step's own script, read from the workflow. */
  const script = () => {
    const lines = readFileSync(join(ROOT, '.github/workflows/refresh-movies.yml'), 'utf8').split('\n');
    const runs = lines.flatMap((line, i) => (/^ +run: \|$/.test(line) ? [i] : []));
    const blocks = runs.map((start) => {
      const indent = lines[start].search(/\S/);
      const rest = lines.slice(start + 1);
      const end = rest.findIndex((line) => line.trim() && line.search(/\S/) <= indent);
      return rest.slice(0, end < 0 ? undefined : end).join('\n');
    });
    return blocks.find((block) => block.includes('GITHUB_STEP_SUMMARY'));
  };

  for (const [outcome, changed, status, says] of [
    ['nothing changed', 'false', 'success', 'No Changes'],
    ['the list was updated', 'true', 'success', 'Updated and Pushed'],
    ['the fetch failed', '', 'failure', 'Did Not Finish (failure)'],
    ['the push failed', 'true', 'failure', 'Did Not Finish (failure)'],
    ['the run was cancelled', '', 'cancelled', 'Did Not Finish (cancelled)'],
  ]) {
    test(outcome, ({}, testInfo) => {
      const values = { 'steps.changes.outputs.changed': changed, 'job.status': status };
      const filled = script().replace(/\$\{\{\s*(.*?)\s*\}\}/g, (_, name) => {
        if (!(name in values)) throw new Error(`The summary uses ${name}: give it a value here`);
        return values[name];
      });
      const summary = testInfo.outputPath('summary.md');
      writeFileSync(summary, '');
      execFileSync('bash', ['-e', '-c', filled], {
        env: { ...process.env, GITHUB_STEP_SUMMARY: summary },
      });
      const text = readFileSync(summary, 'utf8');
      expect(text).toContain(says);
      expect(text.match(/No Changes|Updated and Pushed|Did Not Finish/g)).toHaveLength(1);
    });
  }
});

test.describe('film ids, which watched marks are saved under', () => {
  test.setTimeout(90_000);
  const [film] = movies;

  /** Runs the real script against made-up Letterboxd pages, with this IMDb link on the film's. */
  const refresh = (out, link, ...options) => {
    execFileSync(
      process.execPath,
      [
        '--import',
        resolve('tests/letterboxd-stub.js'),
        join(ROOT, 'scripts/fetch-top250.mjs'),
        '--out',
        out,
        ...options,
      ],
      { env: { ...process.env, STUB_SLUG: film.slug, STUB_LINK: link } }
    );
    return JSON.parse(readFileSync(out, 'utf8')).movies.find((m) => m.slug === film.slug).id;
  };

  const save = (testInfo, list) => {
    const out = testInfo.outputPath('movies.json');
    writeFileSync(out, JSON.stringify({ movies: list }));
    return out;
  };

  test('a film new to the list gets its IMDb id', ({}, testInfo) => {
    const out = save(testInfo, movies.filter((m) => m !== film));
    expect(refresh(out, 'tt0000001')).toBe('tt0000001');
  });

  test('a film that joined without a link keeps its id once it has one', ({}, testInfo) => {
    const out = save(testInfo, movies.filter((m) => m !== film));
    expect(refresh(out, '')).toBe(`lb:${film.slug}`);
    expect(refresh(out, 'tt0000001')).toBe(`lb:${film.slug}`);
  });

  for (const [change, link] of [
    ['is gone', ''],
    ['has changed', 'tt0000001'],
  ]) {
    test(`--refresh keeps the id when the link ${change}`, ({}, testInfo) => {
      expect(refresh(save(testInfo, movies), link, '--refresh')).toBe(film.id);
    });
  }
});

test.describe('how often a film was watched', () => {
  test.setTimeout(90_000);
  const [film] = movies;

  for (const [diary, rewatches, watches, watchedBefore] of [
    ['one viewing', [false], 1, false],
    ['a first viewing and two rewatches', [false, true, true], 3, false],
    ['one viewing, marked as a rewatch', [true], 1, true],
    ['two viewings, both marked as rewatches', [true, true], 2, true],
  ]) {
    test(diary, ({}, testInfo) => {
      const out = testInfo.outputPath('movies.json');
      writeFileSync(out, JSON.stringify({ movies }));
      execFileSync(
        process.execPath,
        [
          '--import',
          resolve('tests/letterboxd-stub.js'),
          join(ROOT, 'scripts/fetch-top250.mjs'),
          '--out',
          out,
        ],
        {
          env: { ...process.env, STUB_SLUG: film.slug, STUB_REWATCHES: JSON.stringify(rewatches) },
        }
      );
      const saved = JSON.parse(readFileSync(out, 'utf8')).movies.find((m) => m.slug === film.slug);
      expect(saved).toMatchObject({ watches, watchedBefore });
    });
  }
});
