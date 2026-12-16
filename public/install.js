(() => {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
  let installPrompt = null;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button button-small app-install-button';
  button.textContent = 'Install App';
  button.hidden = true;
  button.setAttribute('aria-label', 'Install La'Dream Kitchen app');
  const mount = () => {
    const nav = document.querySelector('.site-header nav');
    const portalHeader = document.querySelector('.portal-header');
    if (nav) nav.append(button);
    else if (portalHeader) portalHeader.append(button);
    else document.body.append(button);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true}); else mount();
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (!isStandalone()) {
    button.hidden = false;
    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault(); installPrompt = event; button.hidden = false;
    });
    button.addEventListener('click', async () => {
      if (installPrompt) {
        installPrompt.prompt();
        await installPrompt.userChoice;
        installPrompt = null;
        button.hidden = true;
      } else {
        alert('To install: open your browser menu and choose “Add to Home screen” or “Install app”.');
      }
    });
    window.addEventListener('appinstalled', () => { button.hidden = true; });
  }
})();
