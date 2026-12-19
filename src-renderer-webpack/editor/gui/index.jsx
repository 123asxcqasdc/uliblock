import React from 'react';
import ReactDOM from 'react-dom';
import GUI from './gui.jsx';

import './media-device-chooser-impl.js';
import '../prompt/prompt.js';

const bootLoader = typeof window !== 'undefined' ? window.__uliBootLoader : null;
if (bootLoader && typeof bootLoader.mark === 'function') {
  bootLoader.mark('bundle-eval', 0.58);
} else {
  document.body.classList.add('tw-loaded');
}

const appTarget = document.getElementById('app');
GUI.setAppElement(appTarget);

ReactDOM.render(<GUI />, appTarget);

if (bootLoader && typeof bootLoader.mark === 'function') {
  bootLoader.mark('react-mounted', 0.78);
}

require('./addons');

if (bootLoader && typeof bootLoader.mark === 'function') {
  bootLoader.mark('addons-ready', 0.90);
}

const markEditorReady = () => {
  if (!bootLoader || typeof bootLoader.mark !== 'function') return;
  const finish = () => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => bootLoader.mark('editor-ready', 1));
    } else {
      bootLoader.mark('editor-ready', 1);
    }
  };
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
    Promise.race([
      document.fonts.ready.catch(() => {}),
      new Promise(resolve => setTimeout(resolve, 300))
    ]).then(finish);
  } else {
    finish();
  }
};

EditorPreload.getAdvancedCustomizations().then(({userscript, userstyle}) => {
  if (userstyle) {
    const style = document.createElement('style');
    style.textContent = userstyle;
    document.body.appendChild(style);
  }

  if (userscript) {
    const script = document.createElement('script');
    script.textContent = userscript;
    document.body.appendChild(script);
  }
}).catch(err => {
  console.error(err);
}).finally(() => {
  markEditorReady();
});
