const search = document.querySelector('.search input');
const groups = document.querySelectorAll('[data-status]');
const filter = document.querySelector('#status');
filter.hidden = false;
const normalize = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
search.parentElement.hidden = false;
function updateList() {
  const query = normalize(search.value.trim());
  let total = 0;
  for (const group of groups) {
    const pending = filter.value === 'pending';
    const status = pending ? 'open' : filter.value;
    let matches = 0;
    for (const card of group.querySelectorAll('.project')) {
      card.hidden = (pending && !Number(card.dataset.pending)) || !normalize(card.textContent).includes(query);
      if (!card.hidden) matches++;
    }
    group.hidden = Boolean((query || filter.value) && !matches) || Boolean(status && status !== group.dataset.status);
    group.querySelector('h2 small').textContent = '· ' + matches;
    if (!group.hidden) total += matches;
  }
  const result = document.querySelector('[role=status]');
  result.hidden = total > 0;
  result.textContent = query ? 'Nenhum projeto encontrado. Tente outro termo.' : 'Nenhum projeto nesta situação.';
}
search.addEventListener('input', updateList);
filter.addEventListener('change', updateList);

for (const button of document.querySelectorAll('[data-filter]')) {
  button.addEventListener('click', () => {
    filter.value = button.dataset.filter;
    search.value = '';
    updateList();
    filter.focus({ preventScroll: true });
    filter.scrollIntoView({ block: 'nearest' });
  });
}
