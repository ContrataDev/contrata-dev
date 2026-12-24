const team = document.querySelector('#team');
const options = [...document.querySelectorAll('[form="team"]')];
const button = team.querySelector('button');
const selected = () => options.filter(box => box.checked);
function updateSelection() {
  const count = selected().length;
  button.disabled = count === 0;
  button.textContent = count > 1 ? 'Iniciar com a equipe' : 'Iniciar projeto';
  document.querySelector('#selection').textContent = count + ' de ' + options.length +
    ' selecionados. As candidaturas restantes serão recusadas.';
}
options.forEach(box => box.addEventListener('change', updateSelection));
updateSelection();
team.addEventListener('submit', event => {
  const people = selected();
  const remaining = options.length - people.length;
  const question = 'Iniciar o projeto com ' + people.map(box => box.dataset.name).join(', ') + '?' +
    (remaining ? '\nCandidaturas que serão recusadas: ' + remaining : '');
  if (!people.length || !confirm(question)) event.preventDefault();
});
