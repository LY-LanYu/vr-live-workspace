const [platform, operation, action, room, output, format] = process.argv.slice(2);
if (!['bilibili', 'douyin', 'xhs'].includes(platform) || operation !== 'live' || action !== 'listen' ||
    !/^\d+$/.test(room) || output !== '-o' || format !== 'jsonl') process.exit(64);
setInterval(() => {
  console.log(JSON.stringify({ type: 'gift', text: 'ignored gift' }));
  console.log(JSON.stringify({ type: 'chat', user: { name: '测试用户', id: 'private-id' }, text: `<${platform}>`, raw: { cookie: 'ignored' } }));
}, 70);
