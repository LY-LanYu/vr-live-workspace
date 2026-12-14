const list = document.getElementById('messages');
const audience = location.pathname === '/chat/audience';
const vr = location.pathname === '/chat/vr';
const platforms = { bilibili: 'B 站', douyin: '抖音', xiaohongshu: '小红书' };
document.body.classList.toggle('host', !audience);
document.body.classList.toggle('vr', vr);

let stream;
function connect() {
  if (stream) return;
  stream = new EventSource(audience ? '/api/chat/audience' : '/api/chat/host');
  stream.addEventListener('chat', ({ data }) => {
    const message = JSON.parse(data);
    const row = document.createElement('li');
    if (!audience && platforms[message.platform]) {
      const label = document.createElement('span');
      label.className = 'platform';
      label.textContent = platforms[message.platform];
      row.append(label);
    }
    const author = document.createElement('b');
    author.textContent = message.name ? message.name + '：' : '';
    row.append(author, document.createTextNode(audience ? message.text.slice(0, 180) : message.text));
    list.append(row);
    while (list.children.length > (vr ? 18 : 30) || (list.children.length > 1 && list.scrollHeight > list.clientHeight)) {
      list.firstElementChild.remove();
    }
    setTimeout(() => row.remove(), vr ? 60000 : 28000);
  });
  stream.addEventListener('reset', () => list.replaceChildren());
}
addEventListener('pagehide', () => { stream?.close(); stream = undefined; });
addEventListener('pageshow', connect);
connect();
