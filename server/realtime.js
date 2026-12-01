// Server-Sent Events hub: live document updates, presence and comments per design.
const rooms = new Map(); // designId -> Map(clientId -> client)

function room(designId) {
  let r = rooms.get(designId);
  if (!r) rooms.set(designId, (r = new Map()));
  return r;
}

function send(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function presenceList(designId) {
  const r = rooms.get(designId);
  if (!r) return [];
  return [...r.values()].map((c) => ({
    clientId: c.clientId,
    userId: c.userId,
    name: c.name,
    color: c.color,
    role: c.role,
    pageId: c.pageId,
    selection: c.selection,
  }));
}

export function broadcast(designId, event, data, exceptClientId) {
  const r = rooms.get(designId);
  if (!r) return;
  for (const c of r.values()) if (c.clientId !== exceptClientId) send(c.res, event, data);
}

export function join(designId, client) {
  const r = room(designId);
  r.set(client.clientId, client);
  client.res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  client.res.write('retry: 3000\n\n');
  send(client.res, 'hello', { clientId: client.clientId, presence: presenceList(designId) });
  broadcast(designId, 'presence', { presence: presenceList(designId) });
  const ping = setInterval(() => client.res.write(': ping\n\n'), 25_000);
  client.res.on('close', () => {
    clearInterval(ping);
    r.delete(client.clientId);
    if (!r.size) rooms.delete(designId);
    else broadcast(designId, 'presence', { presence: presenceList(designId) });
  });
}

export function updatePresence(designId, clientId, patch) {
  const c = rooms.get(designId)?.get(clientId);
  if (!c) return false;
  if (typeof patch.pageId === 'string') c.pageId = patch.pageId.slice(0, 64);
  if (Array.isArray(patch.selection)) c.selection = patch.selection.slice(0, 50).map(String);
  broadcast(designId, 'presence', { presence: presenceList(designId) });
  return true;
}
