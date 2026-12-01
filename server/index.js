// Entry point. With REDIRECT_TO set, this instance only forwards visitors to the new
// address (used when the app moves to a new URL) and never touches the database or backup.
import http from 'node:http';

const target = (process.env.REDIRECT_TO || '').replace(/\/$/, '');
if (target) {
  const port = Number(process.env.PORT) || 8787;
  http
    .createServer((req, res) => {
      if (req.url === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end('{"ok":true,"redirect":true}');
      }
      res.writeHead(301, { Location: target + (req.url || '/'), 'Cache-Control': 'public, max-age=86400' });
      res.end();
    })
    .listen(port, () => console.log(`Redirecting every request to ${target}`));
} else {
  await import('./app.js');
}
