const tech = document.querySelector('[name=technologies]');
for (const button of document.querySelectorAll('[data-tech]')) {
  button.onclick = () => {
    const values = tech.value.split(',').map(t => t.trim()).filter(Boolean);
    if (!values.some(t => t.toLowerCase() === button.dataset.tech.toLowerCase())) values.push(button.dataset.tech);
    tech.value = values.join(', ');
  };
}
const items = document.querySelector('#items');
document.querySelector('#add').onclick = () => {
  items.append(document.querySelector('template').content.cloneNode(true));
  items.lastElementChild.querySelector('[name=title]').focus();
};
items.addEventListener('click', event => {
  if (!event.target.matches('[data-remove]')) return;
  const row = event.target.closest('fieldset');
  const id = row.querySelector('[name=itemId]');
  if (id.value !== '0') {
    if (!confirm('Remover este trabalho e sua imagem ao salvar o perfil?')) return;
    id.name = 'removeItem';
    items.append(id);
  }
  row.remove();
});
