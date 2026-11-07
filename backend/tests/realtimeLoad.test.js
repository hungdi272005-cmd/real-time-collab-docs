import { readConfig, validateLoadUri, summarize } from './load/config.js';

test('load config validates counts, timing and document distribution', () => {
  expect(readConfig(['--clients', '100']).writers).toBe(70);
  expect(
    readConfig(['--clients', '10', '--writers', '5', '--documents', '5'])
      .documents
  ).toBe(5);
  for (const args of [
    ['--clients', '0'],
    ['--clients', '1', '--writers', '2'],
    ['--duration', 'NaN'],
    ['--documents', '10', '--writers', '5'],
  ])
    expect(() => readConfig(args)).toThrow();
});

test('load test refuses application databases or remote database URIs', () => {
  expect(
    validateLoadUri('mongodb://localhost:27017/collab_load_test')
  ).toContain('collab_load_test');
  for (const uri of [
    'mongodb://localhost:27017/collab_db',
    'mongodb://localhost:27017/collab_test',
    'mongodb://remote:27017/collab_load_test',
  ])
    expect(() => validateLoadUri(uri)).toThrow();
});

test('latency summaries use nearest-rank percentiles and preserve empty data', () => {
  expect(summarize([100, 1, 10, 20])).toEqual({
    count: 4,
    p50: 10,
    p95: 100,
    max: 100,
  });
  expect(summarize([])).toEqual({ count: 0, p50: null, p95: null, max: null });
});
