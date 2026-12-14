const boot = JSON.parse(document.getElementById('embedded-config').textContent);
const { text, host, label } = boot.theme;
document.getElementById('stage').dataset.host = host;
document.getElementById('host-name').textContent = label;
document.getElementById('topic').textContent = text.mast;
document.getElementById('notice').textContent = text.title;
document.getElementById('standby').textContent = text.standbyHeadline || label;
if (boot.mode === 'live') {
  document.querySelector('.audience-chat').src = 'http://127.0.0.1:7332/chat/audience';
}
