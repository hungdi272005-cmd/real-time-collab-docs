import { monitorEventLoopDelay } from 'node:perf_hooks';
import '../../src/yjsServer.js';

const lag = monitorEventLoopDelay({ resolution: 20 });
lag.enable();
let previousCpu = process.cpuUsage();
let previousTime = performance.now();
const timer = setInterval(() => {
  const cpu = process.cpuUsage();
  const now = performance.now();
  if (process.connected)
    process.send({
      type: 'metrics',
      rssBytes: process.memoryUsage().rss,
      heapBytes: process.memoryUsage().heapUsed,
      cpuPercent:
        ((cpu.user + cpu.system - previousCpu.user - previousCpu.system) /
          1000 /
          (now - previousTime)) *
        100,
      eventLoopP95Ms: lag.percentile(95) / 1e6,
    });
  previousCpu = cpu;
  previousTime = now;
  lag.reset();
}, 500);
timer.unref();
process.on('disconnect', () => {
  clearInterval(timer);
  lag.disable();
});
