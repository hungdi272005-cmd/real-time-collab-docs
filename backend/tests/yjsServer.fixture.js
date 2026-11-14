// Test-only IPC shim: on Windows child.kill('SIGTERM') terminates immediately
// instead of delivering a signal, so emit the signal inside the child process.
import '../src/yjsServer.js';
process.on('message', (message) => {
  if (message === 'shutdown') {
    process.emit('SIGTERM');
    process.disconnect();
  }
});
