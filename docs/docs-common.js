(function () {
  var STORAGE_KEY = 'uli:docs:lang';

  function getInitialLang() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'ru' || saved === 'en') return saved;
    } catch (_e) {
      // ignore
    }
    var navLang = (navigator.language || 'ru').toLowerCase();
    return navLang.startsWith('ru') ? 'ru' : 'en';
  }

  function applyLang(lang) {
    var normalized = lang === 'en' ? 'en' : 'ru';
    document.documentElement.lang = normalized;

    var ruBtn = document.getElementById('lang-ru');
    var enBtn = document.getElementById('lang-en');
    if (ruBtn) {
      ruBtn.classList.toggle('active', normalized === 'ru');
      ruBtn.setAttribute('aria-pressed', normalized === 'ru' ? 'true' : 'false');
    }
    if (enBtn) {
      enBtn.classList.toggle('active', normalized === 'en');
      enBtn.setAttribute('aria-pressed', normalized === 'en' ? 'true' : 'false');
    }

    document.querySelectorAll('[data-i18n-ru][data-i18n-en]').forEach(function (el) {
      el.textContent = normalized === 'en'
        ? el.getAttribute('data-i18n-en')
        : el.getAttribute('data-i18n-ru');
    });

    document.querySelectorAll('.copy-btn').forEach(function (btn) {
      if (btn.dataset.copied !== '1') {
        btn.textContent = normalized === 'en' ? 'Copy' : 'Копировать';
      }
    });

    try {
      localStorage.setItem(STORAGE_KEY, normalized);
    } catch (_e) {
      // ignore
    }
  }

  function setupCodeCopyButtons() {
    document.querySelectorAll('pre').forEach(function (pre) {
      if (pre.parentElement && pre.parentElement.classList.contains('code-wrap')) {
        return;
      }
      var wrap = document.createElement('div');
      wrap.className = 'code-wrap';
      pre.parentNode.insertBefore(wrap, pre);
      wrap.appendChild(pre);

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-btn';
      btn.textContent = document.documentElement.lang === 'en' ? 'Copy' : 'Копировать';
      btn.addEventListener('click', function () {
        var code = pre.innerText || pre.textContent || '';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).then(function () {
            btn.dataset.copied = '1';
            btn.textContent = document.documentElement.lang === 'en' ? 'Copied!' : 'Скопировано!';
            setTimeout(function () {
              btn.dataset.copied = '';
              btn.textContent = document.documentElement.lang === 'en' ? 'Copy' : 'Копировать';
            }, 1400);
          }).catch(function () {});
        }
      });
      wrap.appendChild(btn);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    setupCodeCopyButtons();
    applyLang(getInitialLang());

    var ruBtn = document.getElementById('lang-ru');
    var enBtn = document.getElementById('lang-en');
    if (ruBtn) ruBtn.addEventListener('click', function () { applyLang('ru'); });
    if (enBtn) enBtn.addEventListener('click', function () { applyLang('en'); });
  });
})();
