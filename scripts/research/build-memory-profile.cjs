const { writeFileSync, realpathSync } = require('node:fs');
const { join } = require('node:path');

// Observe each Node process separately; do not add independently timed process peaks.
const peak = { rss: 0, heapUsed: 0, external: 0, arrayBuffers: 0 };
const sample = () => {
  const current = process.memoryUsage();
  for (const key of Object.keys(peak)) peak[key] = Math.max(peak[key], current[key]);
};
sample();
const timer = setInterval(sample, 20);
timer.unref();
process.on('exit', (code) => {
  clearInterval(timer);
  sample();
  const maxRssKiB = process.resourceUsage().maxRSS;
  const beforeGc = process.memoryUsage();
  global.gc();
  const afterGc = process.memoryUsage();
  writeFileSync(join(process.env.AB_BUILD_MEMORY_OUTPUT, `${process.pid}.json`), JSON.stringify({
    code, node: process.version, executable: realpathSync(process.argv[1]), args: process.argv.slice(2),
    sampledPeakBytes: peak, maxRssKiB, beforeGc, afterGc,
  }, null, 2) + '\n');
});
