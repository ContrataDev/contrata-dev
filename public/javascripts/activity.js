const bell = document.querySelector('#alerts');
async function refreshActivity() {
  try {
    if (document.hidden) return;
    const response = await fetch('/central/avisos?count=1', { cache: 'no-store' });
    if (!response.ok || response.redirected) return;
    const { count } = await response.json();
    const badge = bell.querySelector('sup');
    badge.hidden = count < 1;
    badge.textContent = count > 99 ? '99+' : count;
    bell.setAttribute('aria-label', 'Notificações não lidas, ' + count);
  } catch { /* A próxima atualização tenta novamente. */ }
  finally { setTimeout(refreshActivity, 20000); }
}
refreshActivity();
