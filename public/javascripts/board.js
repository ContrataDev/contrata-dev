for (const button of document.querySelectorAll('[data-open]')) {
  button.addEventListener('click', () => {
    const dialog = document.getElementById(button.dataset.open);
    const frame = dialog.querySelector('iframe');
    if (frame) frame.src = frame.dataset.src;
    dialog.showModal();
  });
}
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.onclose = () => dialog.querySelector('iframe')?.removeAttribute('src');
}
