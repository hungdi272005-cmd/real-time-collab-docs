import { parseArgs } from 'node:util';

export const readConfig = (args) => {
  const { values } = parseArgs({
    args,
    options: {
      clients: { type: 'string', default: '10' },
      writers: { type: 'string' },
      documents: { type: 'string', default: '1' },
      duration: { type: 'string', default: '10' },
      interval: { type: 'string', default: '500' },
      'initial-chars': { type: 'string', default: '20000' },
      'ramp-ms': { type: 'string', default: '100' },
      timeout: { type: 'string', default: '30000' },
      'max-sync-ms': { type: 'string', default: '2000' },
      'max-save-ms': { type: 'string', default: '3000' },
      output: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) return { help: true };
  const config = {};
  const limits = {
    clients: [1, 500],
    documents: [1, 500],
    duration: [1, 3600],
    interval: [20, 60000],
    'initial-chars': [0, 1000000],
    'ramp-ms': [0, 10000],
    timeout: [1000, 120000],
    'max-sync-ms': [1, 120000],
    'max-save-ms': [1, 120000],
  };
  for (const [key, [min, max]] of Object.entries(limits)) {
    const number = Number(values[key]);
    if (!Number.isInteger(number) || number < min || number > max)
      throw new Error(`${key} must be an integer between ${min} and ${max}`);
    config[key] = number;
  }
  config.writers = Number(
    values.writers ?? Math.max(1, Math.ceil(config.clients * 0.7))
  );
  if (
    !Number.isInteger(config.writers) ||
    config.writers < 1 ||
    config.writers > config.clients
  )
    throw new Error('writers must be between 1 and clients');
  if (config.documents > config.clients || config.documents > config.writers)
    throw new Error('Each document needs at least one writer');
  return { ...config, output: values.output };
};

export const validateLoadUri = (uri) => {
  const parsed = new URL(uri);
  if (
    parsed.protocol !== 'mongodb:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname) ||
    parsed.pathname !== '/collab_load_test'
  )
    throw new Error(
      'LOAD_MONGODB_URI must point to localhost and database collab_load_test'
    );
  return uri;
};

export const summarize = (samples) => {
  if (!samples.length) return { count: 0, p50: null, p95: null, max: null };
  const sorted = [...samples].sort((a, b) => a - b);
  const percentile = (p) =>
    Math.round(sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] * 100) /
    100;
  return {
    count: sorted.length,
    p50: percentile(0.5),
    p95: percentile(0.95),
    max: percentile(1),
  };
};
