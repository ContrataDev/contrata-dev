const search = document.querySelector('.inbox-head input');
const list = document.querySelector('.contacts');
const normalize = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function filterContacts() {
  const query = normalize(search.value.trim());
  let count = 0;
  for (const contact of list.querySelectorAll('.contact')) {
    contact.hidden = !normalize(contact.textContent).includes(query);
    if (!contact.hidden) count++;
  }
  document.querySelector('#nothing').hidden = count > 0;
}
search.addEventListener('input', filterContacts);

async function updateContacts() {
  if (document.hidden) return;
  const params = new URLSearchParams({ list: '1', active: location.pathname });
  const response = await fetch('/central/conversas?' + params, { cache: 'no-store' });
  if (!response.ok || response.redirected) return;
  const markup = await response.text();
  const position = list.scrollTop;
  const focused = list.contains(document.activeElement) ? document.activeElement.getAttribute('href') : null;
  list.innerHTML = markup;
  filterContacts();
  list.scrollTop = position;
  if (focused) Array.from(list.querySelectorAll('a')).find(a => a.getAttribute('href') === focused)?.focus({ preventScroll:true });
}
if (!document.body.classList.contains('embedded')) setInterval(() => updateContacts().catch(() => {}), 12000);

const thread = document.querySelector('#thread');
const form = document.querySelector('.compose');

function appendMessage(message) {
  if (message.id <= Number(thread.dataset.after)) return;
  thread.querySelector('.hint')?.remove();
  if (thread.dataset.day !== message.day) {
    const day = document.createElement('li');
    day.className = 'date';
    day.textContent = message.day;
    thread.append(day);
    thread.dataset.day = message.day;
  }
  const bubble = document.createElement('li');
  bubble.className = message.mine ? 'bubble mine' : 'bubble';
  if (!message.mine && message.author) {
    const author = document.createElement('strong');
    author.textContent = message.author;
    bubble.append(author);
  }
  const text = document.createElement('span');
  text.textContent = message.text;
  const time = document.createElement('small');
  time.textContent = message.time;
  bubble.append(text, time);
  thread.append(bubble);
  thread.dataset.after = message.id;
  const current = list.querySelector('[aria-current]');
  if (current) {
    current.querySelector('.info span').textContent = (message.mine ? 'Você: ' : '') + message.text;
    current.querySelector('small').textContent = message.time;
    list.prepend(current);
  }
}

async function refresh() {
  const response = await fetch(location.pathname + '?after=' + thread.dataset.after, { cache: 'no-store' });
  if (!response.ok || response.redirected) return;
  const messages = await response.json();
  const follow = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 70;
  messages.forEach(appendMessage);
  if (follow || messages.some(m => m.mine)) thread.scrollTop = thread.scrollHeight;
}

if (thread) {
  thread.scrollTop = thread.scrollHeight;
  setInterval(() => {
    if (!document.hidden) refresh().catch(() => {});
  }, 3500);
}
if (form) {
  const input = form.querySelector('textarea');
  const button = form.querySelector('button');
  const error = form.querySelector('[role=alert]');
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 2 + 'px';
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && matchMedia('(pointer:fine)').matches) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || button.disabled) return;
    error.hidden = true;
    button.disabled = true;
    try {
      const response = await fetch(form.action, {
        method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ text }),
      });
      if (response.status !== 201) throw new Error();
      if (input.value.trim() === text) {
        input.value = '';
        input.style.height = 'auto';
      }
      input.focus();
      await refresh().catch(() => {});
    } catch {
      error.textContent = 'Mensagem não enviada. Confira sua conexão e se a conversa ainda está aberta.';
      error.hidden = false;
    } finally {
      button.disabled = false;
    }
  });
}
