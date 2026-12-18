export function createClient({ hello, onMessage, onConnection }) {
  let socket;
  let attempts = 0;

  function send(message) {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  }

  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(`${protocol}//${location.host}`);
    socket.addEventListener('open', () => {
      send(hello());
      onConnection(true, false);
    });
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.type === 'welcome') attempts = 0;
      onMessage(message);
    });
    socket.addEventListener('close', event => {
      const replaced = event.code === 4001;
      onConnection(false, replaced);
      if (!replaced) setTimeout(connect, Math.min(8000, 1000 * 1.6 ** attempts++));
    });
  }

  return { connect, send };
}
