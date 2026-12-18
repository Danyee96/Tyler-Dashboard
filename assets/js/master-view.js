/* Forward read-only API calls through the authenticated Master Dashboard. */
(() => {
  const origin = document.querySelector('meta[name=master-parent-origin]').content;
  const requests = new Map();
  let sequence = 0;
  const nativeFetch = window.fetch.bind(window);

  window.addEventListener('message', event => {
    if (event.origin !== origin || event.source !== window.parent) return;
    const reply = event.data;
    if (reply?.type === 'ta-master-navigation-ready') {
      document.body.classList.add('master-navigation-ready');
      return;
    }
    if (!reply || reply.type !== 'ta-master-response') return;
    const request = requests.get(reply.id);
    if (!request) return;
    requests.delete(reply.id);
    clearTimeout(request.timer);
    request.resolve(new Response(JSON.stringify(reply.payload), {
      status: reply.status, headers: {'Content-Type':'application/json'},
    }));
  });

  // The source renders its navigation from the same page definitions as the standalone app.
  const nav = document.querySelector('#nav');
  function describe(button) {
    const text = [...button.childNodes].filter(node => node.nodeType === Node.TEXT_NODE)
      .map(node => node.textContent).join('').trim();
    return {page:button.dataset.page, label:text, icon:button.querySelector('.ic')?.textContent || '',
      active:button.getAttribute('aria-current') === 'page'};
  }
  function publishNavigation() {
    const items = [];
    for (const button of nav.querySelectorAll(':scope > button')) {
      if (button.dataset.page) items.push(describe(button));
      else if (button.hasAttribute('aria-controls')) {
        const group = document.getElementById(button.getAttribute('aria-controls'));
        if (group) items.push({...describe(button), children:[...group.querySelectorAll('[data-page]')].map(describe)});
      }
    }
    if (items.length) window.parent.postMessage({type:'ta-master-navigation', items}, origin);
  }
  new MutationObserver(publishNavigation).observe(nav, {childList:true, subtree:true});

  window.fetch = (resource, options = {}) => {
    const url = new URL(resource, location.href);
    if (url.origin !== location.origin || url.pathname !== '/api.php') return nativeFetch(resource, options);
    if ((options.method || 'GET').toUpperCase() !== 'GET') {
      return Promise.resolve(new Response(JSON.stringify({ok:false,error:'Open TA Toolkit to make changes.'}), {status:403}));
    }
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        requests.delete(id);
        reject(new Error('Master Dashboard connection timed out.'));
      }, 18000);
      requests.set(id, {resolve, timer});
      window.parent.postMessage({type:'ta-master-request', id, query:url.search}, origin);
    });
  };
})();
